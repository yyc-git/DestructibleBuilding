// bug-files: demos/v3-1-1-demo/src/core/regionGenLayer.ts
// test-change: arch v2 A - region 契约只 sites（三型统计 / 一致 / 无 roads/forestTrees / 无 tree/prop 类型）
import * as regionGenLayer from "../src/core/regionGenLayer";
import {
  REGION_CELL,
  WORLD_SIZE,
  WORLD_HALF,
  TOWN_SIZE,
  CITY_SIZE,
  NATURE_SIZE,
  GAP_MIN,
  PROVINCE_SIZE,
  REGION_CELLS_SIDE,
  PROVINCES_SIDE,
  fullRegionMap,
  generateRegionMap,
  insideFootprint,
  regionAt,
  regionStats,
  regionsInRect,
  resetRegionCache,
} from "../src/core/regionGenLayer";
import { LAYOUT_SEED } from "../src/core/layout";
import { entitiesInRect, getWorldData, parseEntityKey, resetWorldData } from "../src/core/worldData";
import { buildingGridSpecAt } from "../src/core/gridCity";

const SEED = LAYOUT_SEED;

describe("arch v2 A: region 契约（只 sites）", () => {
  beforeEach(() => {
    resetRegionCache();
    resetWorldData();
  });

  test("常量：区域格 6144 / 16×16 / 16 省 / 三型 footprint 尺寸", () => {
    expect(REGION_CELL).toBe(6144);
    expect(WORLD_SIZE).toBe(98304);
    expect(WORLD_HALF).toBe(49152);
    expect(TOWN_SIZE).toBe(384);
    expect(CITY_SIZE).toBe(2048);
    expect(NATURE_SIZE).toBe(1024);
    expect(GAP_MIN).toBe(2048);
    expect(PROVINCE_SIZE).toBe(24576);
    expect(REGION_CELLS_SIDE).toBe(16);
    expect(PROVINCES_SIDE).toBe(4);
  });

  test("16×16 三型统计（Regions.res 阈值 64/90/102；中心格强制 city）且 regionAt 与全图一致", () => {
    const full = fullRegionMap(SEED);
    expect(full.sites.length).toBe(256);
    const counts: Record<string, number> = { city: 0, town: 0, nature: 0 };
    for (let row = 0; row < 16; row += 1) {
      for (let col = 0; col < 16; col += 1) {
        const x = col * REGION_CELL - WORLD_HALF + REGION_CELL / 2;
        const z = row * REGION_CELL - WORLD_HALF + REGION_CELL / 2;
        const site = regionAt(SEED, x, z);
        expect(site.cellCol).toBe(col);
        expect(site.cellRow).toBe(row);
        expect(site).toEqual(full.sites[row * 16 + col]);
        counts[site.kind] += 1;
      }
    }
    // LAYOUT_SEED 中心格 (8,8) 原本为 nature、被强制改 city → 65/90/101（= 64/90/102 阈值分布再叠加中心强制）
    expect(counts).toEqual({ city: 65, town: 90, nature: 101 });
    const stats = regionStats(SEED);
    expect(stats.cells).toBe(256);
    expect(stats.provinces).toBe(16);
    expect(stats.city).toBe(65);
    expect(stats.town).toBe(90);
    expect(stats.nature).toBe(101);
    // 阈值固定分布 64/90/102：中心格原本已是 city 的 seed 直接呈现 64/90/102
    const fixed = regionStats(20261218);
    expect(fixed.cells).toBe(256);
    expect(fixed.provinces).toBe(16);
    expect(fixed.city).toBe(64);
    expect(fixed.town).toBe(90);
    expect(fixed.nature).toBe(102);
    const center = regionAt(SEED, 0, 0);
    expect(center.cellCol).toBe(8);
    expect(center.cellRow).toBe(8);
    expect(center.kind).toBe("city");
    expect(insideFootprint(center, 0, 0)).toBe(true);
    const provinces = new Set(full.sites.map((s) => Math.floor(s.cellRow / 4) * 4 + Math.floor(s.cellCol / 4)));
    expect(provinces.size).toBe(16);
    const generated = generateRegionMap(SEED);
    expect(generated.length).toBe(256);
    expect(generated.map((s) => s.id)).toEqual(full.sites.map((s) => s.id));
  });

  test("regionsInRect 与 regionAt 一致（单格/跨格/全图）", () => {
    const full = fullRegionMap(SEED);
    for (const site of [full.sites[0], full.sites[100], full.sites[136], full.sites[255]]) {
      const rect = {
        minX: site.centerX - 1,
        minZ: site.centerZ - 1,
        maxX: site.centerX + 1,
        maxZ: site.centerZ + 1,
      };
      const hit = regionsInRect(SEED, rect);
      expect(hit.length).toBeGreaterThan(0);
      expect(hit.some((s) => s.id === regionAt(SEED, site.centerX, site.centerZ).id)).toBe(true);
      for (const s of hit) {
        expect(s.minX <= rect.maxX && s.maxX >= rect.minX && s.minZ <= rect.maxZ && s.maxZ >= rect.minZ).toBe(true);
      }
    }
    const all = regionsInRect(SEED, { minX: -WORLD_HALF, minZ: -WORLD_HALF, maxX: WORLD_HALF, maxZ: WORLD_HALF });
    expect(all.length).toBe(256);
    const rect = { minX: -2000, minZ: -1500, maxX: 3500, maxZ: 4200 };
    const expected = full.sites
      .filter((s) => s.minX <= rect.maxX && s.maxX >= rect.minX && s.minZ <= rect.maxZ && s.maxZ >= rect.minZ)
      .map((s) => s.id);
    expect(regionsInRect(SEED, rect).map((s) => s.id)).toEqual(expected);
  });

  test("fullRegionMap 只含 sites；无 roads/forestTrees 字段与导出；无 tree/prop 实体类型", () => {
    const full = fullRegionMap(SEED);
    expect(Object.keys(full)).toEqual(["sites"]);
    const ns = regionGenLayer as unknown as Record<string, unknown>;
    for (const removed of [
      "queryRect",
      "natureTreeEntitiesOfSite",
      "natureTreeByKey",
      "resetNatureEntityCache",
    ]) {
      expect(typeof ns[removed]).toBe("undefined");
    }
    const data = getWorldData(SEED);
    const rect = { minX: -200, minZ: -200, maxX: 200, maxZ: 200 };
    const ents = entitiesInRect(data, rect);
    for (const e of ents) expect(e.type).toBe("building");
    expect(parseEntityKey("t:10,10:0")).toBeNull();
    expect(parseEntityKey("p:10,10:0")).toBeNull();
    expect(buildingGridSpecAt(SEED, 1536, 1536)).not.toBeNull();
  });

  test("footprint 尺寸与间隙 >= GAP_MIN；city/town 内全有楼、nature 内全无楼", () => {
    const sites = generateRegionMap(SEED);
    let minGap = Number.POSITIVE_INFINITY;
    for (let i = 0; i < sites.length; i += 1) {
      const a = sites[i];
      const size = a.kind === "city" ? 2048 : a.kind === "town" ? 384 : 1024;
      expect(a.maxX - a.minX).toBeCloseTo(size, 6);
      expect(a.maxZ - a.minZ).toBeCloseTo(size, 6);
      for (let j = i + 1; j < sites.length; j += 1) {
        const b = sites[j];
        const dx = Math.max(a.minX - b.maxX, b.minX - a.maxX);
        const dz = Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ);
        const gap = Math.max(dx, dz);
        expect(gap).toBeGreaterThan(0);
        if (gap < minGap) minGap = gap;
      }
    }
    expect(minGap).toBeGreaterThanOrEqual(GAP_MIN);
    const city = sites.find((s) => s.kind === "city");
    const nature = sites.find((s) => s.kind === "nature");
    expect(city).toBeDefined();
    expect(nature).toBeDefined();
    if (!city || !nature) return;
    const col = Math.floor((city.centerX + WORLD_HALF) / 32);
    const row = Math.floor((city.centerZ + WORLD_HALF) / 32);
    expect(buildingGridSpecAt(SEED, col, row)).not.toBeNull();
    const ncol = Math.floor((nature.centerX + WORLD_HALF) / 32);
    const nrow = Math.floor((nature.centerZ + WORLD_HALF) / 32);
    expect(buildingGridSpecAt(SEED, ncol, nrow)).toBeNull();
  });

  test("arch v2 D: L4 区域地块数据源（只 sites / 三型可覆盖 / 中心 city）", () => {
    const sites = fullRegionMap(SEED).sites;
    expect(sites.length).toBe(256);
    expect([...new Set(sites.map((s) => s.kind))].sort()).toEqual(["city", "nature", "town"]);
    const center = regionAt(SEED, 0, 0);
    expect(center.kind).toBe("city");
    expect(center.minX).toBeLessThanOrEqual(0);
    expect(center.maxX).toBeGreaterThanOrEqual(0);
    expect(center.minZ).toBeLessThanOrEqual(0);
    expect(center.maxZ).toBeGreaterThanOrEqual(0);
    for (const k of ["city", "town", "nature"] as const) {
      const site = sites.find((s) => s.kind === k);
      expect(site).toBeDefined();
      if (site) expect(site.maxX - site.minX).toBeGreaterThan(0);
    }
  });
});
