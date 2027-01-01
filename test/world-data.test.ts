// bug-files: demos/v3-1-1-demo/src/core/worldData.ts, demos/v3-1-1-demo/src/core/gridCity.ts, demos/v3-1-1-demo/src/core/entities.ts
// test-change: arch v2 A - building-only 世界数据层（同源/分块/账本聚合/pin）
import { LAYOUT_SEED } from "../src/core/layout";
import { buildingGridSpecAt } from "../src/core/gridCity";
import {
  entityKey,
  entityAt as legacyEntityAt,
  entitiesInRect as legacyInRect,
} from "../src/core/entities";
import {
  getWorldData,
  resetWorldData,
  entityAt,
  buildingAt,
  entitiesInRect,
  iterateRect,
  buildingsInRect,
  wholeBuildingOf,
  stats,
  pinRect,
  parseEntityKey,
} from "../src/core/worldData";
import {
  applyDamageEvent,
  applyDamageEventEager,
  applyDirectHit,
  applyK7Progress,
  compactLedgerEvents,
  createLedger,
  resolveEntityState,
} from "../src/core/destroyLedger";
import { generateRegionMap, insideFootprint, regionAt } from "../src/core/regionGenLayer";
import { wholeBuildingAssetPath } from "../src/core/style";
import { worldXOfCol, worldZOfRow, WORLD_HALF, WORLD_CELL } from "../src/core/worldCoords";

const SEED = LAYOUT_SEED;

function firstCityCell(): { col: number; row: number } {
  const city = generateRegionMap(SEED).find((s) => s.kind === "city");
  if (!city) throw new Error("no city");
  const colMin = Math.max(0, Math.floor((city.minX + WORLD_HALF) / WORLD_CELL));
  const rowMin = Math.max(0, Math.floor((city.minZ + WORLD_HALF) / WORLD_CELL));
  for (let row = rowMin; row < 3072; row += 1) {
    for (let col = colMin; col < 3072; col += 1) {
      if (buildingGridSpecAt(SEED, col, row)) return { col, row };
    }
  }
  throw new Error("no building cell");
}

describe("arch v2 A: worldData building-only 数据层", () => {
  beforeEach(() => {
    resetWorldData();
  });

  test("buildingAt 记录 === buildingGridSpecAt（字段逐项相等，key b:col,row）", () => {
    const data = getWorldData(SEED);
    const { col, row } = firstCityCell();
    const key = entityKey("building", col, row, 0);
    expect(key).toBe(`b:${col},${row}`);
    const rec = buildingAt(data, key);
    expect(rec).not.toBeNull();
    if (!rec) return;
    const spec = buildingGridSpecAt(SEED, col, row);
    expect(spec).not.toBeNull();
    if (!spec) return;
    expect(rec.x).toBe(worldXOfCol(col));
    expect(rec.z).toBe(worldZOfRow(row));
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
    expect(wholeBuildingOf(data, rec).buildingId).toBe(spec.modelId);
    expect(wholeBuildingOf(data, rec).assetPath).toBe(wholeBuildingAssetPath(spec.modelId));
    expect(rec.whole.styleFamily).toBe(spec.district);
    expect(rec.whole.scale).toBe(1);
  });

  test("同 key 重复查询/随机访问后字段确定性；不同 seed 有差异", () => {
    const data = getWorldData(SEED);
    const { col, row } = firstCityCell();
    const key = entityKey("building", col, row, 0);
    const first = buildingAt(data, key);
    expect(first).not.toBeNull();
    if (!first) return;
    for (let i = 0; i < 100; i += 1) {
      const again = buildingAt(data, key);
      expect(again).toEqual(first);
    }
    for (let i = 0; i < 200; i += 1) {
      const c = (col + i * 7) % 3072;
      const r = (row + i * 11) % 3072;
      buildingAt(data, entityKey("building", c, r, 0));
    }
    expect(buildingAt(data, key)).toEqual(first);
    const otherData = getWorldData(SEED + 1);
    const other = buildingAt(otherData, key);
    if (other) expect(JSON.stringify(other)).not.toBe(JSON.stringify(first));
  });

  test("只产 building：iterateRect/entitiesInRect 仅 building；无 tree/prop key/实体", () => {
    const data = getWorldData(SEED);
    const { col, row } = firstCityCell();
    const x = worldXOfCol(col);
    const z = worldZOfRow(row);
    const rect = { minX: x - 160, minZ: z - 160, maxX: x + 160, maxZ: z + 160 };
    const list = entitiesInRect(data, rect);
    expect(list.length).toBeGreaterThan(0);
    for (const e of list) {
      expect(e.type).toBe("building");
      expect(e.key).toMatch(/^b:\d+,\d+$/);
    }
    const map = new Map<string, unknown>();
    const chunks = new Set<string>();
    iterateRect(data, rect, undefined, (e, chunk) => {
      map.set(e.key, e);
      chunks.add(`${chunk.bx},${chunk.bz}`);
    });
    const streamed = [...map.values()] as typeof list;
    streamed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    expect(streamed).toEqual(list);
    expect(chunks.size).toBeGreaterThan(0);
    expect(legacyInRect(SEED, rect)).toEqual(list);
    const e = entityAt(data, entityKey("building", col, row, 0));
    expect(e).not.toBeNull();
    expect(e?.type).toBe("building");
    expect(legacyEntityAt(SEED, entityKey("building", col, row, 0))).toEqual(e);
    expect(parseEntityKey(`t:${col},${row}:0`)).toBeNull();
    expect(parseEntityKey(`p:${col},${row}:0`)).toBeNull();
    expect(entityAt(data, `t:${col},${row}:0`)).toBeNull();
    expect(entityAt(data, `p:${col},${row}:0`)).toBeNull();
    expect(buildingAt(data, `t:${col},${row}:0`)).toBeNull();
    expect(buildingAt(data, `b:${col},${row}:1`)).toBeNull();
  });

  test("buildingsInRect 按 key 升序、覆盖 city/town footprint、repeat 相等", () => {
    const data = getWorldData(SEED);
    const city = generateRegionMap(SEED).find((s) => s.kind === "city");
    if (!city) throw new Error("no city");
    const rect = {
      minX: Math.max(-WORLD_HALF, city.minX),
      minZ: Math.max(-WORLD_HALF, city.minZ),
      maxX: Math.min(WORLD_HALF, city.maxX),
      maxZ: Math.min(WORLD_HALF, city.maxZ),
    };
    const recs = buildingsInRect(data, rect, { cityTownOnly: true });
    expect(recs.length).toBeGreaterThan(0);
    const keys = recs.map((r) => r.key);
    expect([...keys].sort()).toEqual(keys);
    expect(buildingsInRect(data, rect, { cityTownOnly: true })).toEqual(recs);
    for (const r of recs.slice(0, 20)) {
      const site = regionAt(SEED, r.x, r.z);
      expect(site.kind === "city" || site.kind === "town").toBe(true);
      expect(insideFootprint(site, r.x, r.z)).toBe(true);
      expect(wholeBuildingOf(data, r).assetPath.endsWith(".glb")).toBe(true);
      expect(wholeBuildingOf(data, r).scale).toBe(1);
    }
  });

  test("stats 重复查询不重复生成；pinRect 引用计数可观测且释放归零", () => {
    const data = getWorldData(SEED);
    expect(getWorldData(SEED)).toBe(data);
    const { col, row } = firstCityCell();
    const x = worldXOfCol(col);
    const z = worldZOfRow(row);
    const rect = { minX: x - 128, minZ: z - 128, maxX: x + 128, maxZ: z + 128 };
    entitiesInRect(data, rect);
    const s1 = stats(data);
    entitiesInRect(data, rect);
    const s2 = stats(data);
    expect(s2.blockBuilds).toBe(s1.blockBuilds);
    expect(s2.blockHits).toBeGreaterThan(s1.blockHits);
    const release1 = pinRect(data, rect);
    const release2 = pinRect(data, rect);
    expect(stats(data).pinnedBlocks).toBeGreaterThan(0);
    const pinned = stats(data).pinnedBlocks;
    release1();
    expect(stats(data).pinnedBlocks).toBe(pinned);
    release2();
    expect(stats(data).pinnedBlocks).toBe(0);
  });

  test("账本聚合：K7 partial 保留；K7 failed=0 → collapsed/hp=0；L4 致命后 collapsed", () => {
    const { col, row } = firstCityCell();
    const key = entityKey("building", col, row, 0);
    const data = getWorldData(SEED);
    const rec = buildingAt(data, key);
    expect(rec).not.toBeNull();
    if (!rec) return;
    const ledger = createLedger();
    applyK7Progress(ledger, SEED, key, {
      deadParts: ["p:0:wall"],
      failed: 2,
      lost: 1,
      hp: 600,
      collapsed: false,
      stage: "stressing",
    });
    const partial = resolveEntityState(ledger, SEED, key);
    expect(partial?.collapsed).toBe(false);
    expect(partial?.hp).toBe(600);
    expect(partial?.deadParts).toEqual(["p:0:wall"]);
    expect(partial?.failed).toBe(2);
    expect(partial?.lost).toBe(1);

    const doneLedger = createLedger();
    applyK7Progress(doneLedger, SEED, key, { deadParts: ["p:0:wall", "p:1:slab"], failed: 0, lost: 0 });
    const done = resolveEntityState(doneLedger, SEED, key);
    expect(done?.collapsed).toBe(true);
    expect(done?.hp).toBe(0);
    expect(done?.stage).toBe("destroyed");

    const fatal = createLedger();
    const hit = applyDirectHit(fatal, SEED, key, { forceSize: 1e10, originForce: 1e10 });
    expect(hit?.collapsed).toBe(true);
    const fromL3 = resolveEntityState(fatal, SEED, key);
    expect(fromL3?.collapsed).toBe(true);
    expect(fromL3?.hp).toBe(0);
  });

  test("compactLedgerEvents/applyDamageEventEager 大 rect 分块不抛不丢、eager/lazy 等价", () => {
    const rect = { minX: -256, minZ: -256, maxX: 256, maxZ: 256 };
    const lazy = createLedger();
    applyDamageEvent(lazy, {
      kind: "blast",
      ...rect,
      forceSize: 200,
      damageType: "test-large",
      weaponProfile: {},
    });
    const materialized = compactLedgerEvents(lazy, SEED, 1);
    expect(materialized).toBeGreaterThan(0);
    expect(lazy.entries.size).toBe(materialized);
    expect(lazy.events.length).toBe(0);
    const eager = createLedger();
    applyDamageEventEager(eager, SEED, {
      kind: "blast",
      ...rect,
      forceSize: 200,
      damageType: "test-large",
      weaponProfile: {},
    });
    expect(eager.entries.size).toBe(lazy.entries.size);
    const sampleKey = [...lazy.entries.keys()][0];
    expect(resolveEntityState(eager, SEED, sampleKey)).toEqual(resolveEntityState(lazy, SEED, sampleKey));
  });
});
