// bug-files: demos/v3-1-1-demo/src/core/lodPlan.ts demos/v3-1-1-demo/src/core/worldData.ts
// test-change: B2 TASK A-D11 11 档无 cap/960k 全局预算降档迁移（旧 4 档 260/1500/2500/3000 + cap20/60/1024 作废；near-promotion 删除）
import fs from "node:fs";
import path from "node:path";
import {
  BASE_AREA_SIDE,
  L3_LOD_BANDS,
  L3_LOD_DIFF_CAPACITY,
  L3_LOD_MAX_CELLS,
  L3_LOD_MAX_SELECTED,
  L3_LOD_NONE,
  L3_LOD_OFF,
  L3_LOD_OVERHEAD_BUDGET,
  L3_LOD_SELECT_TRI_BUDGET,
  L3_LOD_TOTAL_TRI_BUDGET,
  LOD_INCUMBENT_MARGIN_M,
  LOD_MOVE_EPS,
  LOD_TELEPORT_EPS,
  LOD_SECTORS_PER_SIDE,
  LOD_SECTOR_METERS,
  LOD_WEIGHT_BY_FLOORS_T0,
  LOD_WEIGHT_BY_FLOORS_T1,
  LOD_WEIGHT_BY_FLOORS_T2,
  LOD_WEIGHT_BY_FLOORS_T3,
  L3_LOD_MAX_REACH,
  L3_FOCUS_RAY_MIN_DIR_Y,
  L3LodIndex,
  l3RayGroundFocus,
  createLodSelectionOut,
  createWorldDataLodSource,
  k7TierTriWeightOf,
  lodExtIdOf,
  lodSectorXOf,
  lodSectorZOf,
  areaSideOf,
  tierForDistance,
  tierTriWeightOf,
  type LodSectorBuilding,
  type LodSectorSource,
} from "../src/core/lodPlan";
import { WORLD_HALF } from "../src/core/worldCoords";
import { BLOCK_FOOTPRINT, FLOOR_H } from "../src/gen/layout";
import { LAYOUT_SEED } from "../src/core/layout";
import { buildingsInRect, forEachBuildingInRect, getWorldData } from "../src/core/worldData";

class SynthSectorSource implements LodSectorSource {
  reads = 0;
  constructor(public perSector: number, public overrides?: (sx: number, sz: number) => LodSectorBuilding[]) {}

  forEachBuilding(sx: number, sz: number, visit: (b: LodSectorBuilding) => void): void {
    this.reads += 1;
    if (this.overrides) {
      for (const b of this.overrides(sx, sz)) visit(b);
      return;
    }
    for (let k = 0; k < this.perSector; k += 1) {
      const cell = k * 2;
      const x = sx * LOD_SECTOR_METERS - WORLD_HALF + cell * 32 + 16;
      const z = sz * LOD_SECTOR_METERS - WORLD_HALF + cell * 32 + 16;
      const col = sx * 8 + cell;
      const row = sz * 8 + cell;
      visit({
        key: `b:${col},${row}`,
        worldCol: col,
        worldRow: row,
        x,
        z,
        floors: 1 + (k % 3),
        district: "bay",
      });
    }
  }
}

function makeSectorSource(
  entries: Array<{ x: number; z: number; floors: number; district?: string }>,
  targetSX = 192,
  targetSZ = 192,
): LodSectorSource {
  return {
    forEachBuilding(sx, sz, visit) {
      if (sx !== targetSX || sz !== targetSZ) return;
      for (let i = 0; i < entries.length; i += 1) {
        const e = entries[i];
        const col = Math.floor((e.x + WORLD_HALF) / 32);
        const row = Math.floor((e.z + WORLD_HALF) / 32);
        visit({
          key: `b:${col},${row}`,
          worldCol: col,
          worldRow: row,
          x: e.x,
          z: e.z,
          floors: e.floors,
          district: e.district ?? "bay",
        });
      }
    },
  };
}

describe("LOD R1 5 bands / B areaSide scaling / calibrated weights", () => {
  test("5 bands exact + 960k select budget / 1M total, no cap or triBudget", () => {
    expect(L3_LOD_BANDS.map((b) => [b.radiusM, b.hystM, b.triTarget, b.representation])).toEqual([
      [150, 24, 10000, "k7"],
      [300, 40, 5000, "k7-low"],
      [600, 60, 2500, "k7-lite"],
      [1000, 96, 1000, "k7-mini"],
      [3256, 256, 12, "aggregate-box"],
    ]);
    const baseSide = Math.sqrt((18 * 18 + 18 * 18 + 18 * 18) / 2);
    expect(BASE_AREA_SIDE).toBeCloseTo(baseSide, 9);
    [150, 300, 600, 1000, 3256].forEach((r, i) => expect(L3_LOD_BANDS[i].refDistanceM).toBeCloseTo((r * 3) / baseSide, 9));
    [24, 40, 60, 96, 256].forEach((h, i) => expect(L3_LOD_BANDS[i].refHystM).toBeCloseTo((h * 3) / baseSide, 9));
    expect(L3_LOD_BANDS.every((b) => !("cap" in b) && !("triBudget" in b))).toBe(true);
    expect(L3_LOD_OFF).toBe(5);
    expect(L3_LOD_NONE).toBe(-1);
    expect(LOD_MOVE_EPS).toBe(4);
    expect(LOD_TELEPORT_EPS).toBe(64);
    expect(LOD_INCUMBENT_MARGIN_M).toBe(256);
    expect(L3_LOD_MAX_REACH).toBeGreaterThanOrEqual(4530);
    expect(LOD_SECTOR_METERS).toBe(256);
    expect(L3_LOD_SELECT_TRI_BUDGET).toBe(960000);
    expect(L3_LOD_OVERHEAD_BUDGET).toBe(40000);
    expect(L3_LOD_TOTAL_TRI_BUDGET).toBe(1000000);
    expect(L3_LOD_SELECT_TRI_BUDGET + L3_LOD_OVERHEAD_BUDGET).toBe(L3_LOD_TOTAL_TRI_BUDGET);
    expect(L3_LOD_MAX_SELECTED).toBe(65536);
    expect(L3_LOD_MAX_CELLS).toBe(1369);
    for (let t = 1; t < L3_LOD_BANDS.length; t += 1) {
      expect(L3_LOD_BANDS[t - 1].radiusM + L3_LOD_BANDS[t - 1].hystM).toBeLessThan(
        L3_LOD_BANDS[t].radiusM - L3_LOD_BANDS[t].hystM,
      );
    }
  });

  test("tierForDistance initial / per-band hysteresis boundaries (base f4 areaSide)", () => {
    const n = L3_LOD_BANDS.length;
    for (let i = 0; i < n; i += 1) {
      const band = L3_LOD_BANDS[i];
      expect(tierForDistance(band.radiusM, L3_LOD_NONE)).toBe(i);
      expect(tierForDistance(band.radiusM + 0.001, L3_LOD_NONE)).toBe(i + 1);
      expect(tierForDistance(band.radiusM + band.hystM, i)).toBe(i);
      const aboveHyst = band.radiusM + band.hystM + 0.001;
      expect(tierForDistance(aboveHyst, i)).toBe(i + 1 < n ? i + 1 : L3_LOD_OFF);
      if (i > 0) {
        expect(tierForDistance(band.radiusM - band.hystM, i + 1)).toBe(i);
        expect(tierForDistance(band.radiusM - band.hystM + 0.001, i + 1)).toBe(i + 1);
      }
    }
    const last = L3_LOD_BANDS[n - 1];
    expect(tierForDistance(last.radiusM, L3_LOD_OFF)).toBe(L3_LOD_OFF);
    expect(tierForDistance(last.radiusM, n - 1)).toBe(n - 1);
    expect(tierForDistance(last.radiusM + last.hystM + 0.001, n - 1)).toBe(L3_LOD_OFF);
    expect(tierForDistance(last.radiusM - last.hystM, L3_LOD_OFF)).toBe(n - 1);
    expect(tierForDistance(last.radiusM - last.hystM + 0.001, L3_LOD_OFF)).toBe(L3_LOD_OFF);
    // 基准楼 B 口径边界
    expect(tierForDistance(149.9, L3_LOD_NONE)).toBe(0);
    expect(tierForDistance(150, L3_LOD_NONE)).toBe(0);
    expect(tierForDistance(150.1, L3_LOD_NONE)).toBe(1);
    expect(tierForDistance(300, L3_LOD_NONE)).toBe(1);
    expect(tierForDistance(300.1, L3_LOD_NONE)).toBe(2);
    expect(tierForDistance(600, L3_LOD_NONE)).toBe(2);
    expect(tierForDistance(600.1, L3_LOD_NONE)).toBe(3);
    expect(tierForDistance(1000, L3_LOD_NONE)).toBe(3);
    expect(tierForDistance(1000.1, L3_LOD_NONE)).toBe(4);
    expect(tierForDistance(3256, L3_LOD_NONE)).toBe(4);
    expect(tierForDistance(3256.1, L3_LOD_NONE)).toBe(L3_LOD_OFF);
    // 迟滞
    expect(tierForDistance(174, 0)).toBe(0);
    expect(tierForDistance(174.001, 0)).toBe(1);
    expect(tierForDistance(126, 1)).toBe(0);
    expect(tierForDistance(126.001, 1)).toBe(1);
    expect(tierForDistance(660, 2)).toBe(2);
    expect(tierForDistance(660.001, 2)).toBe(3);
    expect(tierForDistance(540, 3)).toBe(2);
    expect(tierForDistance(540.001, 3)).toBe(3);
    expect(tierForDistance(1096, 3)).toBe(3);
    expect(tierForDistance(1096.001, 3)).toBe(4);
  });

  test("f8 (8 floors, areaSide=27.298) 按 B 口径缩放：186/372/743/1238/4032", () => {
    const side8 = areaSideOf(18, (8 + 1) * 3.6, 18);
    expect(side8).toBeCloseTo(27.2983516, 6);
    const scale = side8 / BASE_AREA_SIDE;
    const ds = [150, 300, 600, 1000, 3256].map((r) => r * scale);
    expect(ds[0]).toBeCloseTo(185.74, 1);
    expect(ds[1]).toBeCloseTo(371.48, 1);
    expect(ds[2]).toBeCloseTo(742.97, 1);
    expect(ds[3]).toBeCloseTo(1238.28, 1);
    expect(ds[4]).toBeCloseTo(4031.83, 1);
    for (let i = 0; i < ds.length; i += 1) {
      expect(tierForDistance(ds[i] - 0.001, L3_LOD_NONE, L3_LOD_BANDS, side8)).toBe(i);
      expect(tierForDistance(ds[i] + 0.001, L3_LOD_NONE, L3_LOD_BANDS, side8)).toBe(i + 1);
    }
    const hs = [24, 40, 60, 96].map((h) => h * scale);
    expect(hs[0]).toBeCloseTo(29.72, 1);
    expect(hs[1]).toBeCloseTo(49.53, 1);
    expect(hs[2]).toBeCloseTo(74.30, 1);
    expect(hs[3]).toBeCloseTo(118.87, 1);
    expect(tierForDistance(174 * scale, 0, L3_LOD_BANDS, side8)).toBe(0);
    expect(tierForDistance(174 * scale + 0.001, 0, L3_LOD_BANDS, side8)).toBe(1);
  });

  test("calibrated weight table T0..T3 (f1..f10 all >0, strictly decreasing per floor)", () => {
    const t0 = [6389, 6389, 12325, 18617, 24267, 27692, 34241, 39079, 47406, 30596, 33423];
    const t1 = [3224, 3224, 6851, 10677, 11522, 11157, 12200, 13374, 14263, 7938, 8814];
    const t2 = [1992, 1992, 3001, 4264, 5527, 6746, 8009, 9381, 10578, 5027, 5525];
    const t3 = [1948, 1948, 2905, 3961, 5016, 6172, 7360, 8547, 9075, 4367, 4851];
    expect(LOD_WEIGHT_BY_FLOORS_T0).toEqual(t0);
    expect(LOD_WEIGHT_BY_FLOORS_T1).toEqual(t1);
    expect(LOD_WEIGHT_BY_FLOORS_T2).toEqual(t2);
    expect(LOD_WEIGHT_BY_FLOORS_T3).toEqual(t3);
    for (let f = 1; f <= 10; f += 1) {
      expect(k7TierTriWeightOf("k7", f)).toBe(t0[f]);
      expect(k7TierTriWeightOf("k7-low", f)).toBe(t1[f]);
      expect(k7TierTriWeightOf("k7-lite", f)).toBe(t2[f]);
      expect(k7TierTriWeightOf("k7-mini", f)).toBe(t3[f]);
      expect(t0[f]).toBeGreaterThan(t1[f]);
      expect(t1[f]).toBeGreaterThan(t2[f]);
      expect(t2[f]).toBeGreaterThan(t3[f]);
      expect(t3[f]).toBeGreaterThan(0);
    }
    expect(k7TierTriWeightOf("k7", 0)).toBe(k7TierTriWeightOf("k7", 1));
    expect(k7TierTriWeightOf("k7", 11)).toBe(k7TierTriWeightOf("k7", 10));
    for (let t = 0; t < 4; t += 1) {
      expect(tierTriWeightOf(t, 7)).toBeGreaterThan(0);
    }
    expect(tierTriWeightOf(4, 7)).toBe(12);
    expect(k7TierTriWeightOf("aggregate-box", 7)).toBe(12);
    expect(tierTriWeightOf(L3_LOD_NONE, 3)).toBe(0);
    expect(tierTriWeightOf(L3_LOD_OFF, 3)).toBe(0);
  });
});


describe("L3LodIndex dense pool / sector grid / incremental syncReach", () => {
  test("swap-remove keeps candidate identity, masks and produces removed diff", () => {
    const entries = [
      { x: 16, z: 16, floors: 1 },
      { x: 48, z: 16, floors: 1 },
      { x: 80, z: 16, floors: 1 },
      { x: 112, z: 16, floors: 1 },
    ];
    const idx = new L3LodIndex(makeSectorSource(entries));
    idx.syncReach(0, 0);
    expect(idx.count).toBe(4);
    const out = createLodSelectionOut();
    idx.plan(0, 0, null, out);
    expect(out.selectedCount).toBe(4);
    const extIds = entries.map((e) => lodExtIdOf(Math.floor((e.x + WORLD_HALF) / 32), Math.floor((e.z + WORLD_HALF) / 32)));
    const removedDense = 0;
    const removedExt = idx.swapRemove(removedDense);
    expect(removedExt).toBe(extIds[0]);
    expect(idx.count).toBe(3);
    for (let i = 1; i < extIds.length; i += 1) {
      expect(idx.denseIndexOfExt(extIds[i])).toBeGreaterThanOrEqual(0);
      expect(idx.tierOfExt(extIds[i])).toBe(tierForDistance(Math.hypot(entries[i].x, entries[i].z), L3_LOD_NONE));
      expect(idx.isSelectedExt(extIds[i])).toBe(true);
      expect(idx.keyOfExt(extIds[i])).toContain("b:");
    }
    expect(idx.denseIndexOfExt(removedExt)).toBe(-1);
    const out2 = createLodSelectionOut();
    out2.selectionVersion = out.selectionVersion;
    idx.plan(0, 0, null, out2);
    expect(out2.removedCount).toBe(1);
    expect(out2.removed[0]).toBe(removedExt);
    expect(out2.addedCount).toBe(0);
    expect(out2.changedTierCount).toBe(0);
    expect(out2.selectionVersion).toBe(out.selectionVersion + 1);
    expect(new Set(idx.keys.slice(0, idx.count)).size).toBe(3);
  });

  test("syncReach 256m single-axis move visits <=2*37 sectors, keysCreated=addedCandidates", () => {
    const source = new SynthSectorSource(4);
    const idx = new L3LodIndex(source);
    const r0 = idx.syncReach(0, 0);
    const sideX = idx.cellSideX;
    const sideZ = idx.cellSideZ;
    expect(sideX).toBeLessThanOrEqual(37);
    expect(sideZ).toBeLessThanOrEqual(37);
    expect(r0.addedSectors).toBe(sideX * sideZ);
    expect(r0.addedSectors).toBeLessThanOrEqual(L3_LOD_MAX_CELLS);
    expect(r0.addedCandidates).toBe(r0.addedSectors * 4);
    expect(idx.stats.keysCreated).toBe(r0.addedCandidates);

    const visitsBefore = idx.stats.sectorVisits;
    const keysBefore = idx.stats.keysCreated;
    const candBefore = idx.stats.addedCandidates;
    const cacheBefore = idx.stats.sectorCacheBuilds;
    const r1 = idx.syncReach(256, 0);
    const visitsDelta = idx.stats.sectorVisits - visitsBefore;
    expect(visitsDelta).toBeLessThanOrEqual(74);
    expect(r1.visitedSectors).toBe(visitsDelta);
    expect(r1.addedSectors).toBe(sideZ);
    expect(r1.removedSectors).toBe(sideZ);
    expect(r1.addedCandidates).toBe(sideZ * 4);
    expect(idx.stats.keysCreated - keysBefore).toBe(r1.addedCandidates);
    expect(idx.stats.addedCandidates - candBefore).toBe(r1.addedCandidates);
    expect(idx.stats.sectorCacheBuilds - cacheBefore).toBe(r1.addedSectors);
    expect(r1.removedCandidates).toBe(sideZ * 4);

    const r2 = idx.syncReach(257, 0);
    expect(r2.addedSectors).toBe(0);
    expect(r2.removedSectors).toBe(0);
    expect(r2.visitedSectors).toBe(0);
    expect(idx.stats.sectorVisits - visitsBefore).toBe(visitsDelta);
    const keysAfter = idx.stats.keysCreated;
    const r3 = idx.syncReach(257, 1);
    expect(r3.visitedSectors).toBe(0);
    expect(idx.stats.keysCreated).toBe(keysAfter);
  });

  test("synthetic source reads only boundary sectors (sectorCacheBuilds)", () => {
    const source = new SynthSectorSource(1);
    const idx = new L3LodIndex(source);
    idx.syncReach(0, 0);
    const readsAfterInit = source.reads;
    expect(readsAfterInit).toBe(idx.stats.sectorCacheBuilds);
    idx.syncReach(0, 256);
    expect(source.reads - readsAfterInit).toBe(idx.stats.sectorCacheBuilds - readsAfterInit);
    expect(source.reads - readsAfterInit).toBeLessThanOrEqual(37);
  });

  test("single focus syncReach keeps square cells<=L3_LOD_MAX_CELLS and one candidate per sector", () => {
    const idx = new L3LodIndex(new SynthSectorSource(1));
    const r = idx.syncReach(0, 0);
    const expectedSideX = lodSectorXOf(L3_LOD_MAX_REACH) - lodSectorXOf(-L3_LOD_MAX_REACH) + 1;
    const expectedSideZ = lodSectorZOf(L3_LOD_MAX_REACH) - lodSectorZOf(-L3_LOD_MAX_REACH) + 1;
    const expectedCells = expectedSideX * expectedSideZ;
    expect(expectedSideX).toBe(36);
    expect(expectedSideZ).toBe(36);
    expect(expectedCells).toBe(1296);
    expect(expectedCells).toBeLessThanOrEqual(L3_LOD_MAX_CELLS);
    expect(idx.cellSideX).toBe(expectedSideX);
    expect(idx.cellSideZ).toBe(expectedSideZ);
    expect(idx.cellCount).toBe(expectedCells);
    expect(r.addedSectors).toBe(expectedCells);
    expect(r.addedCandidates).toBe(expectedCells);
    expect(idx.count).toBe(expectedCells);
    expect(idx.cellMinSX).toBe(lodSectorXOf(-L3_LOD_MAX_REACH));
    expect(idx.cellMaxSX).toBe(lodSectorXOf(L3_LOD_MAX_REACH));
    expect(idx.cellMinSZ).toBe(lodSectorZOf(-L3_LOD_MAX_REACH));
    expect(idx.cellMaxSZ).toBe(lodSectorZOf(L3_LOD_MAX_REACH));

    const idxMax = new L3LodIndex(new SynthSectorSource(1));
    idxMax.syncReach(128, 128);
    expect(idxMax.cellSideX).toBe(37);
    expect(idxMax.cellSideZ).toBe(37);
    expect(idxMax.cellCount).toBe(L3_LOD_MAX_CELLS);
  });

  test("far focus clamps sector grid to L3_LOD_MAX_CELLS without typed-array overflow", () => {
    const idx = new L3LodIndex(new SynthSectorSource(1));
    expect(() => idx.syncReach(400000, 400000)).not.toThrow();
    expect(idx.cellSideX * idx.cellSideZ).toBe(idx.cellCount);
    expect(idx.cellCount).toBeGreaterThan(0);
    expect(idx.cellCount).toBeLessThanOrEqual(L3_LOD_MAX_CELLS);
    expect(idx.cellMinSX).toBeGreaterThanOrEqual(0);
    expect(idx.cellMaxSX).toBeLessThanOrEqual(LOD_SECTORS_PER_SIDE - 1);
    expect(idx.cellMinSZ).toBeGreaterThanOrEqual(0);
    expect(idx.cellMaxSZ).toBeLessThanOrEqual(LOD_SECTORS_PER_SIDE - 1);
    expect(idx.cellBoxData.length).toBe(6 * L3_LOD_MAX_CELLS);
    expect(idx.cellBoxData[6 * (idx.cellCount - 1) + 5]).toBeGreaterThan(0);
  });

  test("incremental syncReach across diagonal / mixed / teleport moves equals fresh sync", () => {
    const moving = new L3LodIndex(new SynthSectorSource(2));
    const foci: Array<[number, number]> = [
      [0, 0],
      [256, 0],
      [256, 256],
      [512, -256],
      [-700, 1200],
      [40, 40],
      [4000, -3000],
      [0, 0],
    ];
    for (const [x, z] of foci) moving.syncReach(x, z);
    const finalX = foci[foci.length - 1][0];
    const finalZ = foci[foci.length - 1][1];
    const fresh = new L3LodIndex(new SynthSectorSource(2));
    fresh.syncReach(finalX, finalZ);
    expect(moving.count).toBe(fresh.count);
    expect(moving.cellSideX).toBe(fresh.cellSideX);
    expect(moving.cellSideZ).toBe(fresh.cellSideZ);
    expect(moving.cellMinSX).toBe(fresh.cellMinSX);
    expect(moving.cellMinSZ).toBe(fresh.cellMinSZ);
    expect(moving.cellCount).toBe(fresh.cellCount);
    const movingExt: number[] = [];
    for (let i = 0; i < moving.count; i += 1) movingExt.push(moving.intToExt[i]);
    const freshExt: number[] = [];
    for (let i = 0; i < fresh.count; i += 1) freshExt.push(fresh.intToExt[i]);
    movingExt.sort((a, b) => a - b);
    freshExt.sort((a, b) => a - b);
    expect(movingExt).toEqual(freshExt);
    const movingKeys = moving.keys.slice(0, moving.count).sort();
    const freshKeys = fresh.keys.slice(0, fresh.count).sort();
    expect(movingKeys).toEqual(freshKeys);
    for (const extId of freshExt) {
      const da = moving.denseIndexOfExt(extId);
      const db = fresh.denseIndexOfExt(extId);
      expect(da).toBeGreaterThanOrEqual(0);
      expect(Array.from(moving.boxData.slice(da * 6, da * 6 + 6))).toEqual(
        Array.from(fresh.boxData.slice(db * 6, db * 6 + 6)),
      );
    }
  });
});

describe("planLodSelection no-cap distance-driven / global budget downgrade / no lost keys", () => {
  test("no cap: 49 buildings within tier2 radius all assigned by distance (no per-tier spill)", () => {
    const entries: Array<{ x: number; z: number; floors: number }> = [];
    for (let dx = -3; dx <= 3; dx += 1) {
      for (let dz = -3; dz <= 3; dz += 1) {
        entries.push({ x: dx * 32 + 16, z: dz * 32 + 16, floors: 1 });
      }
    }
    expect(entries.length).toBe(49);
    const idx = new L3LodIndex(makeSectorSource(entries));
    idx.syncReach(0, 0);
    expect(idx.count).toBe(49);
    expect(new Set(idx.keys.slice(0, idx.count)).size).toBe(49);
    const out = createLodSelectionOut();
    idx.plan(0, 0, null, out);
    const expectedByTier = new Array(L3_LOD_BANDS.length).fill(0);
    let expectedTri = 0;
    for (const e of entries) {
      const side = areaSideOf(18, (e.floors + 1) * 3.6, 18);
      const t = tierForDistance(Math.hypot(e.x, e.z), L3_LOD_NONE, L3_LOD_BANDS, side);
      expectedByTier[t] += 1;
      expectedTri += tierTriWeightOf(t, e.floors);
    }
    expect(Array.from(out.selectedByTier)).toEqual(expectedByTier);
    expect(out.selectedCount).toBe(49);
    expect(expectedByTier[0]).toBeGreaterThan(0);
    expect(Array.from(out.triUsedByTier).reduce((a, b) => a + b, 0)).toBe(expectedTri);
    expect(out.selectionVersion).toBe(1);
  });

  test("global budget overflow: farthest-first downgrade, near tier0 preserved, deterministic", () => {
    const entries: Array<{ x: number; z: number; floors: number }> = [];
    for (let i = 0; i < 10; i += 1) entries.push({ x: 16 + i * 32, z: 16, floors: 1 });
    const build = () => {
      const idx = new L3LodIndex(makeSectorSource(entries));
      idx.syncReach(0, 0);
      return idx;
    };
    const idxA = build();
    const idxB = build();
    const outA = createLodSelectionOut();
    const outB = createLodSelectionOut();
    const budget = 16000;
    // perf 模式：第 7 参显式传 perfTriBudget（运行时默认 Infinity 不检查预算）
    idxA.plan(0, 0, null, outA, false, null, budget);
    idxB.plan(0, 0, null, outB, false, null, budget);
    const sumA = Array.from(outA.triUsedByTier).reduce((a, b) => a + b, 0);
    const sumB = Array.from(outB.triUsedByTier).reduce((a, b) => a + b, 0);
    expect(sumA).toBeLessThanOrEqual(budget);
    expect(sumB).toBe(sumA);
    const assignedA: number[] = [];
    const assignedB: number[] = [];
    const desiredArr: number[] = [];
    const distArr: number[] = [];
    for (let d = 0; d < idxA.count; d += 1) {
      assignedA.push(idxA.tier[d]);
      assignedB.push(idxB.tier[d]);
      desiredArr.push(tierForDistance(idxA.dist[d], L3_LOD_NONE, L3_LOD_BANDS, areaSideOf(18, (idxA.floors[d] + 1) * 3.6, 18)));
      distArr.push(idxA.dist[d]);
    }
    expect(assignedA).toEqual(assignedB);
    // 只降不升 + 轮次式：每栋每轮最多降 1 档；非终端楼降幅 >= 轮次-1；更远楼降幅 >= 更近楼（终端 capped）。
    const drop = assignedA.map((a, d) => a - desiredArr[d]);
    for (let d = 0; d < assignedA.length; d += 1) {
      expect(assignedA[d]).toBeGreaterThanOrEqual(desiredArr[d]);
      expect(drop[d]).toBeLessThanOrEqual(L3_LOD_OFF - desiredArr[d]);
    }
    // rounds 取 planner 实际外层迭代计数（独立计数器），不是 max(drop) 反推。
    const rounds = idxA.lastDowngradeRounds;
    expect(rounds).toBeGreaterThanOrEqual(1);
    expect(idxB.lastDowngradeRounds).toBe(rounds);
    for (let d = 0; d < assignedA.length; d += 1) {
      expect(drop[d]).toBeLessThanOrEqual(rounds);
      const maxAllowed = L3_LOD_OFF - desiredArr[d];
      if (drop[d] === maxAllowed) continue;
      expect(drop[d]).toBeGreaterThanOrEqual(rounds - 1);
    }
    for (let d = 0; d < assignedA.length; d += 1) {
      if (drop[d] <= 0) continue;
      for (let o = 0; o < assignedA.length; o += 1) {
        if (o === d) continue;
        if (distArr[o] > distArr[d] + 1e-6) {
          expect(drop[o]).toBeGreaterThanOrEqual(Math.min(drop[d], L3_LOD_OFF - desiredArr[o]));
        }
      }
    }
    const downgraded = assignedA.map((a, d) => a !== desiredArr[d]);
    expect(downgraded.some((v) => v)).toBe(true);
    // 旧 while 连降会把最远单栋压到 OFF/末档；轮次式下最远楼降幅不超过 planner 实际轮次。
    const farD = distArr.indexOf(Math.max(...distArr));
    expect(drop[farD]).toBeLessThanOrEqual(rounds);
  });

  test("round-based downgrade never multi-drops one building while another is untouched (old while would drop 6 tiers on farthest)", () => {
    const entries = [
      { x: 16, z: 16, floors: 1 },
      { x: 48, z: 16, floors: 1 },
      { x: 80, z: 16, floors: 1 },
    ];
    const idx = new L3LodIndex(makeSectorSource(entries));
    idx.syncReach(0, 16);
    const out = createLodSelectionOut();
    idx.plan(0, 16, null, out, false, null, 10900);
    const rows: Array<{ dist: number; desired: number; assigned: number; drop: number }> = [];
    for (let d = 0; d < idx.count; d += 1) {
      const desired = tierForDistance(idx.dist[d], L3_LOD_NONE, L3_LOD_BANDS, areaSideOf(18, (idx.floors[d] + 1) * 3.6, 18));
      const assigned = idx.tier[d];
      rows.push({ dist: idx.dist[d], desired, assigned, drop: assigned - desired });
    }
    rows.sort((a, b) => a.dist - b.dist);
    expect(rows.every((r) => r.assigned >= r.desired)).toBe(true);
    const maxDrop = Math.max(...rows.map((r) => r.drop));
    expect(idx.lastDowngradeRounds).toBeGreaterThanOrEqual(1);
    expect(maxDrop).toBeLessThanOrEqual(idx.lastDowngradeRounds);
    expect(maxDrop).toBeLessThanOrEqual(2);
    // 公平性：最远楼被降 2 档时，另外两栋必须至少各降 1 档（旧 while 为 6/0/0）。
    expect(rows[0].drop).toBeGreaterThanOrEqual(maxDrop - 1);
    expect(rows[1].drop).toBeGreaterThanOrEqual(maxDrop - 1);
    expect(rows[2].drop).toBe(maxDrop);
  });

  test("incumbent is downgraded later than a non-incumbent (budget tight)", () => {
    const entries = [
      { x: 48, z: 16, floors: 2 },
      { x: 16, z: 16, floors: 2 },
    ];
    const idx = new L3LodIndex(makeSectorSource(entries));
    idx.syncReach(30, 16);
    expect(idx.count).toBe(2);
    const outHigh = createLodSelectionOut();
    idx.plan(30, 16, null, outHigh, false, null, 1e9);
    let nearDense = -1;
    let farDense = -1;
    for (let d = 0; d < idx.count; d += 1) {
      if (idx.pos[2 * d] === 48) nearDense = d;
      if (idx.pos[2 * d] === 16) farDense = d;
    }
    expect(idx.tier[nearDense]).toBe(0);
    expect(idx.tier[farDense]).toBe(0);
    // x=48(d18) incumbent（旧 tier0===desired0），x=16(d14) 设为非 incumbent（旧 tier5≠desired0）：
    // 有效距离 18-256=-238 < 14 → x=16 先降；新权重 f2 T0=12325/T1=6851：降一档 Σweight=12325+6851=19176<=20000<2*12325=24650，x=48 保留 tier0。
    idx.tier[farDense] = 5;
    const out = createLodSelectionOut();
    idx.plan(30, 16, null, out, false, null, 20000);
    expect(idx.tier[farDense]).toBe(1);
    expect(idx.tier[nearDense]).toBe(0);
  });

  test("tier 0 <-> 1 round-trip keeps candidate data / keys intact (pure data layer)", () => {
    const idx = new L3LodIndex(makeSectorSource([{ x: 16, z: 16, floors: 2 }]));
    idx.syncReach(0, 16);
    const extId = idx.intToExt[0];
    const key = idx.keys[0];
    const boxBefore = Array.from(idx.boxData.slice(0, 6));
    const posBefore = Array.from(idx.pos.slice(0, 2));
    const floorsBefore = idx.floors[0];
    const out = createLodSelectionOut();
    idx.plan(0, 16, null, out);
    expect(idx.tierOfExt(extId)).toBe(0);
    const vAfterTier0 = out.selectionVersion;
    const out2 = createLodSelectionOut();
    out2.selectionVersion = vAfterTier0;
    idx.plan(200, 16, null, out2);
    expect(idx.tierOfExt(extId)).toBe(1);
    expect(out2.changedTierCount).toBe(1);
    expect(out2.changedTier[0]).toBe(extId);
    expect(out2.selectionVersion).toBe(vAfterTier0 + 1);
    const out3 = createLodSelectionOut();
    out3.selectionVersion = out2.selectionVersion;
    idx.plan(0, 16, null, out3);
    expect(idx.tierOfExt(extId)).toBe(0);
    expect(out3.changedTierCount).toBe(1);
    expect(idx.keys[0]).toBe(key);
    expect(idx.intToExt[0]).toBe(extId);
    expect(Array.from(idx.boxData.slice(0, 6))).toEqual(boxBefore);
    expect(Array.from(idx.pos.slice(0, 2))).toEqual(posBefore);
    expect(idx.floors[0]).toBe(floorsBefore);
    expect(idx.stats.keysCreated).toBe(1);
  });

  test("selection is distance-only: planeData does not change assigned tier (no near-promotion)", () => {
    const source = makeSectorSource([
      { x: -16, z: 16, floors: 8 },
      { x: 80, z: 16, floors: 10 },
    ]);
    const planeData = new Float32Array(24);
    planeData[0] = 1;
    const idx = new L3LodIndex(source);
    idx.syncReach(0, 16);
    idx.plan(0, 16, planeData, createLodSelectionOut());
    expect(idx.tierOfExt(lodExtIdOf(Math.floor((-16 + WORLD_HALF) / 32), Math.floor((16 + WORLD_HALF) / 32)))).toBe(0);
    expect(idx.tierOfExt(lodExtIdOf(Math.floor((80 + WORLD_HALF) / 32), Math.floor((16 + WORLD_HALF) / 32)))).toBe(
      tierForDistance(Math.hypot(80, 0), L3_LOD_NONE),
    );
    const idxNoPlane = new L3LodIndex(source);
    idxNoPlane.syncReach(0, 16);
    idxNoPlane.plan(0, 16, null, createLodSelectionOut());
    expect(idxNoPlane.tierOfExt(lodExtIdOf(Math.floor((-16 + WORLD_HALF) / 32), Math.floor((16 + WORLD_HALF) / 32)))).toBe(0);
    expect(idxNoPlane.tierOfExt(lodExtIdOf(Math.floor((80 + WORLD_HALF) / 32), Math.floor((16 + WORLD_HALF) / 32)))).toBe(
      tierForDistance(Math.hypot(80, 0), L3_LOD_NONE),
    );
  });

  test("diff buffers capacity constants are sufficient for max candidates", () => {
    expect(L3_LOD_DIFF_CAPACITY).toBeGreaterThanOrEqual(46656);
    const out = createLodSelectionOut();
    expect(out.added.length).toBe(L3_LOD_DIFF_CAPACITY);
    expect(out.removed.length).toBe(L3_LOD_DIFF_CAPACITY);
    expect(out.changedTier.length).toBe(L3_LOD_DIFF_CAPACITY);
    expect(out.selectedByTier.length).toBe(L3_LOD_BANDS.length);
    expect(out.triUsedByTier.length).toBe(L3_LOD_BANDS.length);
  });

  test("hysteresis state stores final assigned when budget downgrades, next frame stays stable", () => {
    const entries = [
      { x: 16, z: 16, floors: 1 },
      { x: 272, z: 16, floors: 1 },
    ];
    const idx = new L3LodIndex(makeSectorSource(entries));
    idx.syncReach(16, 16);
    const nearExt = lodExtIdOf(Math.floor((16 + WORLD_HALF) / 32), Math.floor((16 + WORLD_HALF) / 32));
    const farExt = lodExtIdOf(Math.floor((272 + WORLD_HALF) / 32), Math.floor((16 + WORLD_HALF) / 32));
    const nearDense = idx.denseIndexOfExt(nearExt);
    const farDense = idx.denseIndexOfExt(farExt);
    const side = areaSideOf(BLOCK_FOOTPRINT, (1 + 1) * FLOOR_H, BLOCK_FOOTPRINT);
    const nearDesired = tierForDistance(0, L3_LOD_NONE, L3_LOD_BANDS, side);
    const farDesired = tierForDistance(256, L3_LOD_NONE, L3_LOD_BANDS, side);
    expect(nearDesired).toBe(0);
    expect(farDesired).toBe(2);
    const totalWeight = tierTriWeightOf(nearDesired, 1) + tierTriWeightOf(farDesired, 1);
    const budget = 7000;
    expect(totalWeight).toBeGreaterThan(budget);
    const out = createLodSelectionOut();
    idx.plan(16, 16, null, out, false, null, budget);
    expect(idx.tier[nearDense]).toBeGreaterThan(nearDesired);
    expect(idx.tier[farDense]).toBeGreaterThan(farDesired);
    expect(idx.prevTier[nearDense]).toBe(idx.tier[nearDense]);
    expect(idx.prevTier[farDense]).toBe(idx.tier[farDense]);
    const nearTierFrame1 = idx.tier[nearDense];
    const farTierFrame1 = idx.tier[farDense];
    idx.plan(16, 16, null, out, false, null, budget);
    expect(idx.tier[nearDense]).toBe(nearTierFrame1);
    expect(idx.tier[farDense]).toBe(farTierFrame1);
    expect(idx.prevTier[nearDense]).toBe(nearTierFrame1);
    expect(idx.prevTier[farDense]).toBe(farTierFrame1);
    expect(out.changed).toBe(false);
  });

  test("markSelected dead prevTier writer removed; prevTier only written in plan write-back", () => {
    const idx = new L3LodIndex(makeSectorSource([{ x: 16, z: 16, floors: 1 }]));
    expect((idx as unknown as { markSelected?: unknown }).markSelected).toBeUndefined();
    const src = fs.readFileSync(path.join(__dirname, "..", "src", "core", "lodPlan.ts"), "utf8");
    expect(src).not.toContain("markSelected");
    expect(src).not.toContain("_sortNear");
  });
});

describe("IK 焦点射线地面交点：近水平连续回退与 t 上限 clamp", () => {
  test("dir.y ∈ [-0.05, 0] 回退相机投影无跳变；低于阈值时焦点有限且不超过 L3_LOD_MAX_REACH", () => {
    const camX = 12, camY = 30, camZ = -7;
    for (const dy of [-0.05, -0.04, -0.02, -0.01, -0.001, -0.0001, 0]) {
      const dz = Math.sqrt(1 - dy * dy);
      const f = l3RayGroundFocus(camX, camY, camZ, 0, dy, dz);
      expect(Number.isFinite(f.focusX)).toBe(true);
      expect(Number.isFinite(f.focusZ)).toBe(true);
      expect(f.focusX).toBe(camX);
      expect(f.focusZ).toBe(camZ);
    }
    const dyLow = L3_FOCUS_RAY_MIN_DIR_Y - 1e-3;
    const fLow = l3RayGroundFocus(camX, camY, camZ, 0, dyLow, Math.sqrt(1 - dyLow * dyLow));
    const distLow = Math.hypot(fLow.focusX - camX, fLow.focusZ - camZ);
    expect(distLow).toBeGreaterThan(0);
    expect(distLow).toBeLessThanOrEqual(L3_LOD_MAX_REACH + 1e-6);
    const dx = Math.sqrt(1 - 0.06 * 0.06);
    const fFar = l3RayGroundFocus(camX, 100000, camZ, dx, -0.06, 0);
    expect(Math.hypot(fFar.focusX - camX, fFar.focusZ - camZ)).toBeCloseTo(L3_LOD_MAX_REACH * dx, 4);
    expect(L3_FOCUS_RAY_MIN_DIR_Y).toBe(-0.05);
  });
});

describe("worldData.forEachBuildingInRect zero-alloc source helper", () => {
  test("visits same buildings as buildingsInRect and matches sector source", () => {
    const data = getWorldData(LAYOUT_SEED);
    const rect = { minX: -256, minZ: -256, maxX: 256, maxZ: 256 };
    const keys: string[] = [];
    forEachBuildingInRect(data, rect, (rec) => {
      keys.push(rec.key);
    });
    const ref = buildingsInRect(data, rect).map((r) => r.key);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.slice().sort()).toEqual(ref.sort());

    const sectorKeys: string[] = [];
    createWorldDataLodSource(data).forEachBuilding(192, 192, (b) => sectorKeys.push(b.key));
    const sectorRef = buildingsInRect(data, {
      minX: 0,
      minZ: 0,
      maxX: 256,
      maxZ: 256,
    })
      .filter(
        (r) =>
          Math.floor((r.x + WORLD_HALF) / 256) === 192 && Math.floor((r.z + WORLD_HALF) / 256) === 192,
      )
      .map((r) => r.key);
    expect(sectorKeys.slice().sort()).toEqual(sectorRef.sort());

    const OriginalSet = globalThis.Set;
    const OriginalMap = globalThis.Map;
    let allocs = 0;
    const OrigSetAny: any = OriginalSet;
    const OrigMapAny: any = OriginalMap;
    class CountingSet extends OrigSetAny {
      constructor(...args: any[]) {
        super(...args);
        allocs += 1;
      }
    }
    class CountingMap extends OrigMapAny {
      constructor(...args: any[]) {
        super(...args);
        allocs += 1;
      }
    }
    const globalStore = globalThis as unknown as { Set: unknown; Map: unknown };
    globalStore.Set = CountingSet;
    globalStore.Map = CountingMap;
    let visited = 0;
    try {
      forEachBuildingInRect(data, rect, () => {
        visited += 1;
      });
    } finally {
      globalStore.Set = OriginalSet;
      globalStore.Map = OriginalMap;
    }
    expect(visited).toBe(keys.length);
    expect(allocs).toBe(0);
  });
});

describe("R-P1 stable radix order equivalence (eff asc, dist asc, index asc; no plane/inside)", () => {
  const cellOf = (wc: number, wr: number) => ({
    x: wc * 32 - WORLD_HALF + 16,
    z: wr * 32 - WORLD_HALF + 16,
  });
  const makeBucketedSource = (
    getActive: () => Array<{ x: number; z: number }>,
  ): LodSectorSource => ({
    forEachBuilding(sx, sz, visit) {
      for (const e of getActive()) {
        const col = Math.floor((e.x + WORLD_HALF) / 32);
        const row = Math.floor((e.z + WORLD_HALF) / 32);
        const sxE = Math.floor((e.x + WORLD_HALF) / LOD_SECTOR_METERS);
        const szE = Math.floor((e.z + WORLD_HALF) / LOD_SECTOR_METERS);
        if (sxE !== sx || szE !== sz) continue;
        visit({ key: `b:${col},${row}`, worldCol: col, worldRow: row, x: e.x, z: e.z, floors: 1, district: "bay" });
      }
    },
  });
  const refOrder = (idx: L3LodIndex, prevTierBefore: Int8Array, tierBefore: Uint8Array): number[] => {
    const n = idx.count;
    const incumbentRef = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) {
      const desired = tierForDistance(idx.dist[i], prevTierBefore[i], L3_LOD_BANDS, areaSideOf(18, (idx.floors[i] + 1) * 3.6, 18));
      incumbentRef[i] = tierBefore[i] !== L3_LOD_OFF && tierBefore[i] === desired ? 0 : 1;
    }
    const ref: number[] = [];
    for (let i = 0; i < n; i += 1) ref.push(i);
    ref.sort((a, b) => {
      const ea = idx.dist[a] - (incumbentRef[a] === 0 ? LOD_INCUMBENT_MARGIN_M : 0);
      const eb = idx.dist[b] - (incumbentRef[b] === 0 ? LOD_INCUMBENT_MARGIN_M : 0);
      if (ea !== eb) return ea - eb;
      if (idx.dist[a] !== idx.dist[b]) return idx.dist[a] - idx.dist[b];
      return a - b;
    });
    return ref;
  };

  test("200 random cases (n=0..256, ties) match stable comparator + tail -1", () => {
    const grid: Array<{ x: number; z: number }> = [];
    for (let row = 0; row < 16; row += 1) {
      for (let col = 0; col < 16; col += 1) grid.push(cellOf(1536 + col, 1536 + row));
    }
    let buckets = new Map<number, Array<{ x: number; z: number }>>();
    const source: LodSectorSource = {
      forEachBuilding(sx, sz, visit) {
        const list = buckets.get((sx << 12) | sz);
        if (!list) return;
        for (const e of list) {
          const col = Math.floor((e.x + WORLD_HALF) / 32);
          const row = Math.floor((e.z + WORLD_HALF) / 32);
          visit({ key: `b:${col},${row}`, worldCol: col, worldRow: row, x: e.x, z: e.z, floors: 1, district: "bay" });
        }
      },
    };
    const idx = new L3LodIndex(source);
    const out = createLodSelectionOut();
    let seed = 0x1234567;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let sawTie = false;
    for (let c = 0; c < 200; c += 1) {
      const forceTie = c === 2 || c === 3 || c === 6 || c === 7;
      const n = c === 0 ? 0 : c === 1 ? 1 : forceTie ? 256 : Math.floor(rnd() * 257);
      const shuffled = grid.slice();
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rnd() * (i + 1));
        const t = shuffled[i];
        shuffled[i] = shuffled[j];
        shuffled[j] = t;
      }
      const active = shuffled.slice(0, n);
      buckets = new Map();
      for (const e of active) {
        const k = (lodSectorXOf(e.x) << 12) | lodSectorZOf(e.z);
        const list = buckets.get(k);
        if (list) list.push(e);
        else buckets.set(k, [e]);
      }
      idx.clear();
      idx.syncReach(0, 0);
      expect(idx.count).toBe(n);
      const fx = forceTie ? 256 : (rnd() - 0.5) * 64;
      const fz = forceTie ? 256 : (rnd() - 0.5) * 64;
      const prevTierBefore = idx.prevTier.slice(0, n);
      const tierBefore = idx.tier.slice(0, n);
      idx.plan(fx, fz, null, out);
      expect(idx.stats.sortComparisons).toBe(0);
      const ref = refOrder(idx, prevTierBefore, tierBefore);
      for (let i = 0; i < n; i += 1) {
        if (idx.order[i] !== ref[i]) {
          throw new Error(`radix mismatch case=${c} i=${i} got=${idx.order[i]} ref=${ref[i]} n=${n}`);
        }
        if (i > 0 && idx.dist[ref[i]] === idx.dist[ref[i - 1]]) sawTie = true;
      }
      for (let i = n; i < idx.capacity; i += 1) {
        if (idx.order[i] !== -1) {
          throw new Error(`tail not -1 case=${c} i=${i} got=${idx.order[i]} n=${n}`);
        }
      }
    }
    expect(sawTie).toBe(true);
  });

  test("all-ties + n=0/1 + shrinking n keeps tail -1; planeData does not alter order", () => {
    const entries = [
      cellOf(1536, 1536),
      cellOf(1535, 1536),
      cellOf(1537, 1536),
      cellOf(1536, 1535),
      cellOf(1536, 1537),
      cellOf(1535, 1535),
      cellOf(1537, 1537),
    ];
    const active = entries;
    const idx = new L3LodIndex(makeBucketedSource(() => active));
    idx.syncReach(0, 0);
    expect(idx.count).toBe(entries.length);
    const out = createLodSelectionOut();
    const prevTierBefore0 = idx.prevTier.slice(0, idx.count);
    const tierBefore0 = idx.tier.slice(0, idx.count);
    idx.plan(16, 16, null, out);
    expect(idx.stats.sortComparisons).toBe(0);
    const order0 = Array.from(idx.order.subarray(0, idx.count));
    expect(order0).toEqual(refOrder(idx, prevTierBefore0, tierBefore0));
    let duplicateDist = false;
    for (let i = 1; i < idx.count; i += 1) {
      for (let j = 0; j < i; j += 1) {
        if (idx.dist[i] === idx.dist[j]) duplicateDist = true;
      }
    }
    expect(duplicateDist).toBe(true);

    const allOutPlane = new Float32Array(24);
    allOutPlane[3] = -1;
    const prevTierBefore1 = idx.prevTier.slice(0, idx.count);
    const tierBefore1 = idx.tier.slice(0, idx.count);
    idx.plan(16, 16, allOutPlane, out);
    expect(Array.from(idx.order.subarray(0, idx.count))).toEqual(refOrder(idx, prevTierBefore1, tierBefore1));

    const empty = new L3LodIndex(makeBucketedSource(() => []));
    empty.syncReach(0, 0);
    expect(empty.count).toBe(0);
    empty.plan(0, 0, null, out);
    expect(empty.order.every((v) => v === -1)).toBe(true);
    expect(empty.stats.sortComparisons).toBe(0);

    const one = new L3LodIndex(makeBucketedSource(() => [cellOf(1536, 1536)]));
    one.syncReach(0, 0);
    one.plan(0, 0, null, out);
    expect(one.order[0]).toBe(0);
    for (let i = 1; i < one.capacity; i += 1) expect(one.order[i]).toBe(-1);

    idx.count = 3;
    const prevTierBefore2 = idx.prevTier.slice(0, 3);
    const tierBefore2 = idx.tier.slice(0, 3);
    idx.plan(16, 16, null, out);
    expect(Array.from(idx.order.subarray(0, 3))).toEqual(refOrder(idx, prevTierBefore2, tierBefore2));
    for (let i = 3; i < idx.capacity; i += 1) {
      if (idx.order[i] !== -1) throw new Error(`shrink tail not -1 i=${i} got=${idx.order[i]}`);
    }
  });
});
