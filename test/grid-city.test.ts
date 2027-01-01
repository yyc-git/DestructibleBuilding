// bug-files: demos/v3-1-1-demo/src/core/gridCity.ts, demos/v3-1-1-demo/src/core/worldData.ts
// test-change: arch v2 A - 32m grid 方格生成（无 WFC/无树/无道具）+ 确定性 + 共享同源 + 性能
import * as fs from "node:fs";
import * as path from "node:path";
import { buildingGridSpecAt, type BuildingGridSpec } from "../src/core/gridCity";
import { styleForWorld, styleMix32, wholeBuildingAssetPath } from "../src/core/style";
import {
  LAYOUT_SEED,
  isRetailKind,
  isTraditionalKind,
  kindFloorsMax,
  legalKindsForDistrict,
} from "../src/core/layout";
import {
  generateRegionMap,
  insideFootprint,
  regionAt,
  resetRegionCache,
  type RegionSite,
} from "../src/core/regionGenLayer";
import {
  buildingAt,
  cellLookAt,
  entitiesInRect,
  entityKey,
  getWorldData,
  parseEntityKey,
  resetWorldData,
} from "../src/core/worldData";
import {
  WORLD_CELL,
  WORLD_HALF,
  worldXOfCol,
  worldZOfRow,
  worldColOfX,
  worldRowOfZ,
} from "../src/core/worldCoords";

const SEED = LAYOUT_SEED;

resetRegionCache();
const SITES = generateRegionMap(SEED);
const FIRST_CITY = SITES.find((s) => s.kind === "city") as RegionSite;
const FIRST_TOWN = SITES.find((s) => s.kind === "town") as RegionSite;
const FIRST_NATURE = SITES.find((s) => s.kind === "nature") as RegionSite;

function cellsInFootprint(site: RegionSite): Array<{ col: number; row: number }> {
  const colMin = Math.max(0, Math.floor((site.minX + WORLD_HALF) / WORLD_CELL));
  const colMax = Math.min(3071, Math.floor((site.maxX + 1e-6 + WORLD_HALF) / WORLD_CELL));
  const rowMin = Math.max(0, Math.floor((site.minZ + WORLD_HALF) / WORLD_CELL));
  const rowMax = Math.min(3071, Math.floor((site.maxZ + 1e-6 + WORLD_HALF) / WORLD_CELL));
  const out: Array<{ col: number; row: number }> = [];
  for (let row = rowMin; row <= rowMax; row += 1) {
    for (let col = colMin; col <= colMax; col += 1) {
      if (insideFootprint(site, worldXOfCol(col), worldZOfRow(row))) out.push({ col, row });
    }
  }
  return out;
}

function pickEvenly<T>(list: readonly T[], count: number): T[] {
  if (list.length <= count) return [...list];
  const out: T[] = [];
  const step = list.length / count;
  for (let i = 0; i < count; i += 1) out.push(list[Math.floor(i * step)]);
  return out;
}

function lcg(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

function u(seed: number, salt: number, col: number, row: number): number {
  return (styleMix32(seed, salt, col, row) >>> 8) / 0x1000000;
}

describe("arch v2 A: grid 方格生成（32m 每格一栋，无 WFC）", () => {
  beforeEach(() => {
    resetWorldData();
  });

  test("确定性：同 seed 同格 100 次相等；随机顺序访问后相等；不同 seed 有差异", () => {
    const cells = pickEvenly(cellsInFootprint(FIRST_CITY), 24);
    const specs: BuildingGridSpec[] = [];
    for (const c of cells) {
      const spec = buildingGridSpecAt(SEED, c.col, c.row);
      expect(spec).not.toBeNull();
      if (!spec) continue;
      for (let i = 0; i < 100; i += 1) {
        expect(buildingGridSpecAt(SEED, c.col, c.row)).toEqual(spec);
      }
      specs.push(spec);
    }
    expect(specs.length).toBe(cells.length);
    const rnd = lcg(0x1234);
    for (let i = 0; i < 1000; i += 1) {
      const col = Math.floor(rnd() * 3072);
      const row = Math.floor(rnd() * 3072);
      buildingGridSpecAt(SEED, col, row);
    }
    for (let i = 0; i < cells.length; i += 1) {
      const c = cells[i];
      expect(buildingGridSpecAt(SEED, c.col, c.row)).toEqual(specs[i]);
    }
    const sample = specs[0];
    const other = buildingGridSpecAt(SEED + 1, sample.worldCol, sample.worldRow);
    if (other) {
      expect(JSON.stringify(other)).not.toBe(JSON.stringify(sample));
    } else {
      expect(other).toBeNull();
    }
  });

  test("city/town footprint 采样 1000 格 100% 有楼；nature 与 footprint 外 100% null", () => {
    const cityCells = cellsInFootprint(FIRST_CITY);
    const townCells = cellsInFootprint(FIRST_TOWN);
    expect(cityCells.length).toBeGreaterThan(900);
    expect(townCells.length).toBeGreaterThan(0);
    const combined = [...cityCells, ...townCells];
    const sample = pickEvenly(combined, 1000);
    expect(sample.length).toBe(1000);
    let nonNull = 0;
    for (const c of sample) {
      if (buildingGridSpecAt(SEED, c.col, c.row) !== null) nonNull += 1;
    }
    expect(nonNull).toBe(1000);

    const natureCells = pickEvenly(cellsInFootprint(FIRST_NATURE), 1000);
    expect(natureCells.length).toBe(1000);
    for (const c of natureCells) expect(buildingGridSpecAt(SEED, c.col, c.row)).toBeNull();

    const citySite = regionAt(SEED, 0, 0);
    const colMin = Math.max(0, Math.floor((citySite.minX + WORLD_HALF) / WORLD_CELL));
    const colMax = Math.min(3071, Math.floor((citySite.maxX - 1e-6 + WORLD_HALF) / WORLD_CELL));
    const rowMin = Math.max(0, Math.floor((citySite.minZ + WORLD_HALF) / WORLD_CELL));
    const rowMax = Math.min(3071, Math.floor((citySite.maxZ - 1e-6 + WORLD_HALF) / WORLD_CELL));
    const outside: Array<{ col: number; row: number }> = [];
    const rnd = lcg(0xbeef);
    for (let i = 0; i < 200000 && outside.length < 1000; i += 1) {
      const col = Math.floor(rnd() * 3072);
      const row = Math.floor(rnd() * 3072);
      if (col >= colMin && col <= colMax && row >= rowMin && row <= rowMax) continue;
      const x = worldXOfCol(col);
      const z = worldZOfRow(row);
      const site = regionAt(SEED, x, z);
      if (insideFootprint(site, x, z)) continue;
      outside.push({ col, row });
    }
    expect(outside.length).toBe(1000);
    for (const c of outside) expect(buildingGridSpecAt(SEED, c.col, c.row)).toBeNull();

    const outOfBounds = [
      { col: -1, row: 0 },
      { col: 0, row: -1 },
      { col: 3072, row: 0 },
      { col: 0, row: 3072 },
    ];
    for (const c of outOfBounds) expect(buildingGridSpecAt(SEED, c.col, c.row)).toBeNull();
  });

  test("只产 building：无 lot/tree/prop/tile/road 字段；entityKey 仍 b:col,row", () => {
    const cell = cellsInFootprint(FIRST_CITY)[100];
    const spec = buildingGridSpecAt(SEED, cell.col, cell.row);
    expect(spec).not.toBeNull();
    if (!spec) return;
    for (const k of ["lot", "tree", "prop", "tile", "road", "trees", "props", "park"]) {
      expect(spec).not.toHaveProperty(k);
    }
    expect(spec.key).toBe(`b:${cell.col},${cell.row}`);
    expect(spec.key).toBe(entityKey("building", cell.col, cell.row, 0));
    expect(spec.x).toBe(worldXOfCol(cell.col));
    expect(spec.z).toBe(worldZOfRow(cell.row));
    expect(spec.inCityTownFootprint).toBe(true);
    expect(spec.regionKind).toBe("city");
    expect(spec.regionId).toBe(regionAt(SEED, spec.x, spec.z).id);
    expect(parseEntityKey(spec.key)).toEqual({
      type: "building",
      worldCol: cell.col,
      worldRow: cell.row,
      slot: 0,
    });
    expect(parseEntityKey(`t:${cell.col},${cell.row}:0`)).toBeNull();
    expect(parseEntityKey(`p:${cell.col},${cell.row}:0`)).toBeNull();
    const data = getWorldData(SEED);
    const ents = entitiesInRect(data, {
      minX: spec.x - 160,
      minZ: spec.z - 160,
      maxX: spec.x + 160,
      maxZ: spec.z + 160,
    });
    expect(ents.length).toBeGreaterThan(0);
    for (const e of ents) {
      expect(e.type).toBe("building");
      expect(e.key).toMatch(/^b:\d+,\d+$/);
    }
  });

  test("数据单源：worldData 记录与 buildingGridSpecAt 字段逐项相等（两消费路径同源）", () => {
    const data = getWorldData(SEED);
    const cells = pickEvenly(cellsInFootprint(FIRST_CITY), 16);
    for (const c of cells) {
      const key = entityKey("building", c.col, c.row, 0);
      const spec = buildingGridSpecAt(SEED, c.col, c.row);
      expect(spec).not.toBeNull();
      if (!spec) continue;
      const rec = buildingAt(data, key);
      expect(rec).not.toBeNull();
      if (!rec) continue;
      expect(rec.key).toBe(spec.key);
      expect(rec.worldCol).toBe(spec.worldCol);
      expect(rec.worldRow).toBe(spec.worldRow);
      expect(rec.x).toBe(spec.x);
      expect(rec.z).toBe(spec.z);
      expect(rec.district).toBe(spec.district);
      expect(rec.kind).toBe(spec.kind);
      expect(rec.floors).toBe(spec.floors);
      expect(rec.style).toBe(spec.style);
      expect(rec.variant).toBe(spec.variant);
      expect(rec.design).toBe(spec.design);
      expect(rec.designHigh).toBe(spec.designHigh);
      expect(rec.partitions).toBe(spec.partitions);
      expect(rec.furniture).toBe(spec.furniture);
      expect(rec.retail).toBe(spec.retail);
      expect(rec.traditional).toBe(spec.traditional);
      expect(rec.yaw).toBe(spec.yaw);
      expect(rec.modelId).toBe(spec.modelId);
      expect(rec.regionId).toBe(spec.regionId);
      expect(rec.regionKind).toBe(spec.regionKind);
      expect(rec.inCityTownFootprint).toBe(spec.inCityTownFootprint);
      expect(rec.big).toBe(false);
      expect(rec.lot).toBe("building");
      expect(rec.whole.buildingId).toBe(spec.modelId);
      expect(rec.whole.assetPath).toBe(wholeBuildingAssetPath(spec.modelId));
      expect(rec.whole.styleFamily).toBe(spec.district);
      expect(rec.whole.scale).toBe(1);
      // 独立调用（L3/L4 同一函数）也逐项相等
      const again = buildingGridSpecAt(SEED, rec.worldCol, rec.worldRow);
      expect(again).toEqual(spec);
    }
  });

  test("styleMix32 每字段独立（salt 公式对得上 + 查询顺序交换无影响）", () => {
    const cell = cellsInFootprint(FIRST_CITY)[500];
    const spec = buildingGridSpecAt(SEED, cell.col, cell.row);
    expect(spec).not.toBeNull();
    if (!spec) return;
    const col = cell.col;
    const row = cell.row;
    const district = spec.district;
    const legal = legalKindsForDistrict(district);
    expect(spec.kind).toBe(legal[Math.floor(u(SEED, 0x4b49, col, row) * legal.length) % legal.length]);
    const maxFloors = kindFloorsMax(spec.kind, district);
    expect(spec.floors).toBe(1 + Math.floor(u(SEED, 0x464c, col, row) * maxFloors));
    expect(spec.style).toBe(Math.floor(u(SEED, 0x5354, col, row) * 8));
    expect(spec.variant).toBe(Math.floor(u(SEED, 0x5641, col, row) * 4));
    expect(spec.partitions).toBe(Math.floor(u(SEED, 0x5041, col, row) * 5));
    expect(spec.furniture).toBe([0, 0.5, 1][Math.floor(u(SEED, 0x4655, col, row) * 3)]);
    const designHigh = u(SEED, 0x4448, col, row) < 0.5;
    expect(spec.designHigh).toBe(designHigh);
    expect(spec.design).toBe(spec.style + (designHigh ? 8 : 0));
    expect(spec.retail).toBe(district !== "neon" && isRetailKind(spec.kind));
    expect(spec.traditional).toBe(district !== "neon" && isTraditionalKind(spec.kind));
    expect(spec.yaw).toBe(Math.floor(u(SEED, 0x5941, col, row) * 4) * (Math.PI / 2));
    expect(spec.district).toBe(styleForWorld(SEED, spec.x, spec.z));
    expect(spec.district).toBe(styleForWorld(SEED, worldXOfCol(col), worldZOfRow(row)));
    const cells = cellsInFootprint(FIRST_CITY).slice(0, 40);
    const forward = cells.map((c) => buildingGridSpecAt(SEED, c.col, c.row));
    const reverse = [...cells].reverse().map((c) => buildingGridSpecAt(SEED, c.col, c.row)).reverse();
    expect(reverse).toEqual(forward);
  });

  test("性能：1000 次 grid 查询 p95 <= 0.1ms（缓存后不重算全图）", () => {
    const cells = cellsInFootprint(FIRST_CITY);
    for (let i = 0; i < 200; i += 1) {
      const c = cells[i % cells.length];
      buildingGridSpecAt(SEED, c.col, c.row);
    }
    const rnd = lcg(0x99);
    const samples: number[] = [];
    for (let i = 0; i < 1000; i += 1) {
      const c = cells[Math.floor(rnd() * cells.length)];
      const t0 = performance.now();
      buildingGridSpecAt(SEED, c.col, c.row);
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)];
    // eslint-disable-next-line no-console
    console.log(`[grid-city perf] samples=1000 p95=${p95.toFixed(5)}ms`);
    expect(p95).toBeLessThanOrEqual(0.1);
  });

  test("cellLookAt 与 buildingGridSpecAt 同字段断言（L3/L4 消费路径契约一致）", () => {
    const data = getWorldData(SEED);
    const cells = pickEvenly(cellsInFootprint(FIRST_CITY), 16);
    for (const c of cells) {
      const spec = buildingGridSpecAt(SEED, c.col, c.row);
      expect(spec).not.toBeNull();
      if (!spec) continue;
      const look = cellLookAt(data, c.col, c.row);
      expect(look.valid).toBe(true);
      expect(look.x).toBe(spec.x);
      expect(look.z).toBe(spec.z);
      expect(look.district).toBe(spec.district);
      expect(look.kind).toBe(spec.kind);
      expect(look.floors).toBe(spec.floors);
      expect(look.style).toBe(spec.style);
      expect(look.variant).toBe(spec.variant);
      expect(look.design).toBe(spec.design);
      expect(look.designHigh).toBe(spec.designHigh);
      expect(look.partitions).toBe(spec.partitions);
      expect(look.furniture).toBe(spec.furniture);
      expect(look.retail).toBe(spec.retail);
      expect(look.traditional).toBe(spec.traditional);
      expect(look.park).toBe(false);
      expect(look.lot).toBe("building");
      expect(look.buildingId).toBe(spec.modelId);
      expect(look.big).toBe(false);
    }
    const natureCell = cellsInFootprint(FIRST_NATURE)[0];
    const empty = cellLookAt(data, natureCell.col, natureCell.row);
    expect(empty.valid).toBe(true);
    expect(empty.park).toBe(true);
    expect(empty.lot).toBe("park");
    const invalid = cellLookAt(data, -1, 0);
    expect(invalid.valid).toBe(false);
  });

  test("坐标映射：worldColOfX/worldRowOfZ 与逆函数一致；越界 null", () => {
    const col = 1500;
    const row = 1600;
    const x = worldXOfCol(col);
    const z = worldZOfRow(row);
    expect(worldColOfX(x)).toBe(col);
    expect(worldRowOfZ(z)).toBe(row);
    expect(buildingGridSpecAt(SEED, -1, 0)).toBeNull();
    expect(buildingGridSpecAt(SEED, 0, 3072)).toBeNull();
  });

});
