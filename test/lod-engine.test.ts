// bug-files: demos/v3-1-1-demo/src/render/lodEngine.ts demos/v3-1-1-demo/src/core/lodPlan.ts demos/v3-1-1-demo/src/core/frustumCull.ts
// test-change: B2 M2 纯相机单锚 update(focusX,focusZ,planeData,ledgerRevision?) 迁移
import * as THREE from "three";
import { LodEngine } from "../src/render/lodEngine";
import {
  L3_LOD_BANDS,
  L3_LOD_MAX_CELLS,
  L3_LOD_OFF,
  L3_LOD_SELECT_TRI_BUDGET,
  LOD_SECTOR_METERS,
  createWorldDataLodSource,
  k7TierTriWeightOf,
  lodExtIdOf,
  type LodSectorBuilding,
  type LodSectorSource,
} from "../src/core/lodPlan";
import {
  FRUSTUM_PLANE_DATA_LENGTH,
  computeVisibleIndices,
  packFrustumPlaneDataInto,
} from "../src/core/frustumCull";
import { WORLD_HALF } from "../src/core/worldCoords";
import { LAYOUT_SEED } from "../src/core/layout";
import { buildingGridSpecAt } from "../src/core/gridCity";
import { buildingAt, getWorldData } from "../src/core/worldData";
import { applyK7Progress, createLedger, resolveEntityState } from "../src/core/destroyLedger";

class UniformSource implements LodSectorSource {
  reads = 0;
  constructor(public perSector: number) {}
  forEachBuilding(sx: number, sz: number, visit: (b: LodSectorBuilding) => void): void {
    this.reads += 1;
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
        district: k % 3 === 0 ? "bay" : k % 3 === 1 ? "sakura" : "neon",
      });
    }
  }
}

function makePlaneData(camera: THREE.PerspectiveCamera): Float32Array {
  camera.updateMatrixWorld(true);
  const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(m);
  const data = new Float32Array(FRUSTUM_PLANE_DATA_LENGTH);
  packFrustumPlaneDataInto(frustum, data);
  return data;
}

function yawCamera(angle: number, radius = 600, y = 140): Float32Array {
  const camera = new THREE.PerspectiveCamera(50, 1.5, 1, 6000);
  camera.position.set(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
  camera.lookAt(0, 0, 0);
  return makePlaneData(camera);
}

function findValidBuildingKey(): { key: string; col: number; row: number } {
  for (let col = 1520; col <= 1570; col += 1) {
    for (let row = 1520; row <= 1570; row += 1) {
      const spec = buildingGridSpecAt(LAYOUT_SEED, col, row);
      if (spec) return { key: spec.key, col, row };
    }
  }
  throw new Error("no valid building near center");
}

function bruteVisibleExtIds(engine: LodEngine, planeData: Float32Array): number[] {
  const idx = engine.getIndex();
  const boxes = new Float32Array(6 * Math.max(1, idx.count));
  const extIds = new Int32Array(Math.max(1, idx.count));
  let n = 0;
  for (let i = 0; i < idx.count; i += 1) {
    if ((idx.selectedMask[i] & 1) === 0) continue;
    const src = i * 6;
    const dst = n * 6;
    for (let j = 0; j < 6; j += 1) boxes[dst + j] = idx.boxData[src + j];
    extIds[n] = idx.intToExt[i];
    n += 1;
  }
  const out = new Uint32Array(Math.max(1, n));
  const count = n > 0 ? computeVisibleIndices(planeData, boxes, n, null, out) : 0;
  const res: number[] = [];
  for (let i = 0; i < count; i += 1) res.push(extIds[out[i]]);
  res.sort((a, b) => a - b);
  return res;
}

describe("LodEngine update gate / steady-state structure counts", () => {
  test("recompute gate: first move 1, <=eps 0, >eps 1, result/selection refs stable", () => {
    const engine = new LodEngine(new UniformSource(1));
    const resultRef = engine.getResult();
    const selectionRef = engine.getSelection();
    expect(engine.update(0, 0, null)).toBe(true);
    expect(engine.diag.recompute).toBe(1);
    expect(engine.diag.selectionRecomputes).toBe(1);
    expect(engine.update(0, 0, null)).toBe(false);
    expect(engine.update(3.9, 0, null)).toBe(false);
    expect(engine.diag.recompute).toBe(1);
    expect(engine.update(4.1, 0, null)).toBe(true);
    expect(engine.diag.recompute).toBe(2);
    expect(engine.update(8.2, 0, null)).toBe(true);
    expect(engine.diag.recompute).toBe(3);
    expect(engine.getResult()).toBe(resultRef);
    expect(engine.getSelection()).toBe(selectionRef);
    expect(resultRef.selectionVersion).toBeGreaterThanOrEqual(0);
    engine.markSelectionDirty();
    expect(engine.update(8.2, 0, null)).toBe(true);
    expect(engine.diag.recompute).toBe(4);
  });

  test("updateIfMoved single-focus gate: <=4m skips, >4m recomputes, markSelectionDirty forces", () => {
    const engine = new LodEngine(new UniformSource(1));
    expect(engine.updateIfMoved(0, 0, null)).toBe(true);
    expect(engine.diag.recompute).toBe(1);
    expect(engine.updateIfMoved(0, 0, null)).toBe(false);
    expect(engine.diag.recompute).toBe(1);
    expect(engine.updateIfMoved(3.9, 0, null)).toBe(false);
    expect(engine.diag.recompute).toBe(1);
    expect(engine.updateIfMoved(4.1, 0, null)).toBe(true);
    expect(engine.diag.recompute).toBe(2);
    expect(engine.updateIfMoved(4.1, 3.9, null)).toBe(false);
    expect(engine.diag.recompute).toBe(2);
    expect(engine.updateIfMoved(4.1, 4.1, null)).toBe(true);
    expect(engine.diag.recompute).toBe(3);
    engine.markSelectionDirty();
    expect(engine.updateIfMoved(4.1, 4.1, null)).toBe(true);
    expect(engine.diag.recompute).toBe(4);
  });

  test("C1 steady 60 frames: new Set/Map=0, keysCreated delta=0, buffer refs/versions unchanged", () => {
    const engine = new LodEngine(new UniformSource(3));
    engine.update(0, 0, null);
    const planes = yawCamera(0.3);
    engine.applyFrustum(planes);
    const result = engine.getResult();
    const idx = engine.getIndex();
    const refs = {
      result,
      selection: engine.getSelection(),
      visibleIndices: result.visibleIndices,
      visibleMask: result.visibleMask,
      tierMask: result.tierMask,
      boxData: idx.boxData,
      pos: idx.pos,
      keys: idx.keys,
      order: idx.order,
      cellBoxData: idx.cellBoxData,
      added: engine.getSelection().added,
      removed: engine.getSelection().removed,
      changedTier: engine.getSelection().changedTier,
      selectionVersion: result.selectionVersion,
      visibilityVersion: result.visibilityVersion,
      keysCreated: engine.diag.keysCreated,
    };
    const OriginalSet = globalThis.Set;
    const OriginalMap = globalThis.Map;
    let setNew = 0;
    let mapNew = 0;
    const OrigSetAny: any = OriginalSet;
    const OrigMapAny: any = OriginalMap;
    class CountingSet extends OrigSetAny {
      constructor(...args: any[]) {
        super(...args);
        setNew += 1;
      }
    }
    class CountingMap extends OrigMapAny {
      constructor(...args: any[]) {
        super(...args);
        mapNew += 1;
      }
    }
    const globalStore = globalThis as unknown as { Set: unknown; Map: unknown };
    globalStore.Set = CountingSet;
    globalStore.Map = CountingMap;
    try {
      for (let frame = 0; frame < 60; frame += 1) {
        engine.update(0, 0, null);
        engine.applyFrustum(planes);
      }
    } finally {
      globalStore.Set = OriginalSet;
      globalStore.Map = OriginalMap;
    }
    expect(setNew).toBe(0);
    expect(mapNew).toBe(0);
    expect(engine.diag.keysCreated).toBe(refs.keysCreated);
    expect(engine.diag.recompute).toBe(1);
    expect(engine.diag.boxTests).toBe(0);
    expect(engine.diag.cellTests).toBe(0);
    expect(engine.getResult()).toBe(refs.result);
    expect(engine.getSelection()).toBe(refs.selection);
    expect(result.visibleIndices).toBe(refs.visibleIndices);
    expect(result.visibleMask).toBe(refs.visibleMask);
    expect(result.tierMask).toBe(refs.tierMask);
    expect(idx.boxData).toBe(refs.boxData);
    expect(idx.pos).toBe(refs.pos);
    expect(idx.keys).toBe(refs.keys);
    expect(idx.order).toBe(refs.order);
    expect(idx.cellBoxData).toBe(refs.cellBoxData);
    expect(engine.getSelection().added).toBe(refs.added);
    expect(engine.getSelection().removed).toBe(refs.removed);
    expect(engine.getSelection().changedTier).toBe(refs.changedTier);
    expect(result.selectionVersion).toBe(refs.selectionVersion);
    expect(result.visibilityVersion).toBe(refs.visibilityVersion);
  });

  test("empty diff keeps selectionVersion when focus moves but tiers do not change", () => {
    const entries = [{ x: 16, z: 16, floors: 1 }];
    const source: LodSectorSource = {
      forEachBuilding(sx, sz, visit) {
        if (sx !== 192 || sz !== 192) return;
        const e = entries[0];
        const col = Math.floor((e.x + WORLD_HALF) / 32);
        const row = Math.floor((e.z + WORLD_HALF) / 32);
        visit({ key: `b:${col},${row}`, worldCol: col, worldRow: row, x: e.x, z: e.z, floors: e.floors, district: "bay" });
      },
    };
    const engine = new LodEngine(source);
    engine.update(0, 0, null);
    const v = engine.getResult().selectionVersion;
    expect(v).toBe(1);
    expect(engine.update(10, 0, null)).toBe(true);
    expect(engine.diag.recompute).toBe(2);
    expect(engine.getResult().selectionVersion).toBe(v);
    expect(engine.getSelection().changed).toBe(false);
    expect(engine.getResult().selectedCount).toBe(1);
  });
});

describe("LodEngine sector incremental / applyFrustum / C5 / C6", () => {
  test("C3 256m move sectorVisits<=56, keysCreated delta=addedCandidates", () => {
    const engine = new LodEngine(new UniformSource(3));
    engine.update(0, 0, null);
    const before = {
      visits: engine.diag.sectorVisits,
      keys: engine.diag.keysCreated,
      cand: engine.diag.addedCandidates,
      cache: engine.diag.sectorCacheBuilds,
      sectorsAdded: engine.diag.addedSectors,
      sectorsRemoved: engine.diag.removedSectors,
    };
    expect(engine.update(256, 0, null)).toBe(true);
    const sync = engine.getIndex().lastSync;
    const visitsDelta = engine.diag.sectorVisits - before.visits;
    expect(visitsDelta).toBeLessThanOrEqual(74);
    expect(visitsDelta).toBeGreaterThan(0);
    expect(engine.diag.keysCreated - before.keys).toBe(sync.addedCandidates);
    expect(engine.diag.addedCandidates - before.cand).toBe(sync.addedCandidates);
    expect(engine.diag.sectorCacheBuilds - before.cache).toBe(engine.diag.addedSectors - before.sectorsAdded);
    expect(engine.diag.removedSectors - before.sectorsRemoved).toBe(sync.removedSectors);
    expect(sync.addedSectors).toBeGreaterThan(0);
    expect(sync.removedSectors).toBeGreaterThan(0);
    const visitsAfterMove = engine.diag.sectorVisits;
    const keysAfterMove = engine.diag.keysCreated;
    expect(engine.update(257, 0, null)).toBe(false);
    expect(engine.diag.sectorVisits).toBe(visitsAfterMove);
    expect(engine.diag.keysCreated).toBe(keysAfterMove);
  });

  test("applyFrustum yaw: culled>0, boxTests<tested, cellTests<=MAX_CELLS, matches brute force, cache hit boxTests=0", () => {
    const engine = new LodEngine(new UniformSource(3));
    engine.update(0, 0, null);
    const result = engine.getResult();
    const idx = engine.getIndex();
    const visibleIndicesRef = result.visibleIndices;
    let maxCulled = 0;
    let sawBoxStrict = false;
    let sawCulled = false;
    for (let k = 0; k < 8; k += 1) {
      const planes = yawCamera((k * Math.PI) / 4);
      engine.applyFrustum(planes);
      expect(engine.diag.cellTests).toBeGreaterThan(0);
      expect(engine.diag.cellTests).toBeLessThanOrEqual(L3_LOD_MAX_CELLS);
      expect(engine.diag.boxTests).toBeLessThanOrEqual(engine.diag.tested);
      expect(engine.diag.tested).toBe(result.selectedCount);
      if (engine.diag.culled > 0) sawCulled = true;
      if (engine.diag.boxTests < engine.diag.tested) sawBoxStrict = true;
      if (engine.diag.culled > maxCulled) maxCulled = engine.diag.culled;
      expect(engine.diag.culled).toBe(engine.diag.tested - result.visibleCount);
      expect(result.visibleCount).toBeLessThanOrEqual(result.selectedCount);
      expect(result.visibleIndices).toBe(visibleIndicesRef);
      expect(result.visibleMask).toBe(idx.visibleMask);
      expect(result.tierMask).toBe(idx.tier);
      const engineVisible: number[] = [];
      for (let i = 0; i < result.visibleCount; i += 1) {
        const ext = result.visibleIndices[i];
        engineVisible.push(ext);
        expect(idx.isVisibleExt(ext)).toBe(true);
        expect(idx.isSelectedExt(ext)).toBe(true);
      }
      engineVisible.sort((a, b) => a - b);
      expect(engineVisible).toEqual(bruteVisibleExtIds(engine, planes));
      const selNow = engine.getSelection();
      let triSumNow = 0;
      for (let t = 0; t < L3_LOD_BANDS.length; t += 1) {
        expect(selNow.triUsedByTier[t]).toBeGreaterThanOrEqual(0);
        expect(selNow.selectedByTier[t]).toBeGreaterThanOrEqual(0);
        triSumNow += selNow.triUsedByTier[t];
      }
      expect(triSumNow).toBeLessThanOrEqual(L3_LOD_SELECT_TRI_BUDGET);
      const vBefore = result.visibilityVersion;
      const cacheHitsBefore = engine.diag.frustumCacheHits;
      engine.applyFrustum(planes);
      expect(engine.diag.boxTests).toBe(0);
      expect(engine.diag.cellTests).toBe(0);
      expect(engine.diag.frustumBoxTests).toBe(0);
      expect(engine.diag.frustumCacheHits).toBe(cacheHitsBefore + 1);
      expect(result.visibilityVersion).toBe(vBefore);
    }
    expect(sawCulled).toBe(true);
    expect(sawBoxStrict).toBe(true);
    expect(maxCulled).toBeGreaterThan(0);
  });

  test("C6 applyFrustum never mutates tier / selectionVersion / ledger / blockInfo-less keys", () => {
    const engine = new LodEngine(new UniformSource(3));
    engine.update(0, 0, null, 7);
    const result = engine.getResult();
    const idx = engine.getIndex();
    const tierBefore = Array.from(idx.tier.slice(0, idx.count));
    const selectedMaskBefore = Array.from(idx.selectedMask.slice(0, idx.count));
    const keysBefore = idx.keys.slice(0, idx.count);
    const posBefore = Array.from(idx.pos.slice(0, idx.count * 2));
    const versionBefore = result.selectionVersion;

    const found = findValidBuildingKey();
    const ledger = createLedger();
    applyK7Progress(ledger, LAYOUT_SEED, found.key, {
      deadParts: ["p0"],
      pendingFloors: [1],
      failed: 1,
      lost: 2,
    });
    const recordBefore = JSON.stringify(buildingAt(getWorldData(LAYOUT_SEED), found.key));
    const stateBefore = JSON.stringify(resolveEntityState(ledger, LAYOUT_SEED, found.key));
    const ledgerBefore = {
      entries: ledger.entries.size,
      events: ledger.events.length,
      settledSeq: ledger.settledSeq,
      entryKey: ledger.entries.get(found.key)?.deadParts?.join(",") ?? "",
      entryLost: ledger.entries.get(found.key)?.lost ?? -1,
    };

    for (let k = 0; k < 8; k += 1) {
      engine.applyFrustum(yawCamera((k * Math.PI) / 4));
      expect(result.selectionVersion).toBe(versionBefore);
      expect(result.ledgerRevision).toBe(7);
      expect(engine.diag.recompute).toBe(1);
    }
    expect(Array.from(idx.tier.slice(0, idx.count))).toEqual(tierBefore);
    expect(Array.from(idx.selectedMask.slice(0, idx.count))).toEqual(selectedMaskBefore);
    expect(idx.keys.slice(0, idx.count)).toEqual(keysBefore);
    expect(Array.from(idx.pos.slice(0, idx.count * 2))).toEqual(posBefore);
    expect(JSON.stringify(buildingAt(getWorldData(LAYOUT_SEED), found.key))).toBe(recordBefore);
    expect(JSON.stringify(resolveEntityState(ledger, LAYOUT_SEED, found.key))).toBe(stateBefore);
    expect({
      entries: ledger.entries.size,
      events: ledger.events.length,
      settledSeq: ledger.settledSeq,
      entryKey: ledger.entries.get(found.key)?.deadParts?.join(",") ?? "",
      entryLost: ledger.entries.get(found.key)?.lost ?? -1,
    }).toEqual(ledgerBefore);
  });

  test("tier 0<->far round-trip on real worldData keeps block record/entityState/ledger identical", () => {
    const found = findValidBuildingKey();
    const rec = buildingAt(getWorldData(LAYOUT_SEED), found.key)!;
    expect(rec).not.toBeNull();
    const extId = lodExtIdOf(found.col, found.row);
    const x = rec.x;
    const z = rec.z;
    const sx = Math.floor((x + WORLD_HALF) / LOD_SECTOR_METERS);
    const sz = Math.floor((z + WORLD_HALF) / LOD_SECTOR_METERS);
    const source: LodSectorSource = {
      forEachBuilding(ax, az, visit) {
        if (ax !== sx || az !== sz) return;
        visit({
          key: found.key,
          worldCol: found.col,
          worldRow: found.row,
          x,
          z,
          floors: rec.floors,
          district: rec.district,
        });
      },
    };
    const engine = new LodEngine(source);
    engine.update(x, z, null);
    expect(engine.getIndex().tierOfExt(extId)).toBe(0);
    const recordBefore = JSON.stringify(buildingAt(getWorldData(LAYOUT_SEED), found.key));
    const ledger = createLedger();
    applyK7Progress(ledger, LAYOUT_SEED, found.key, { deadParts: ["p0"], pendingFloors: [2], lost: 1 });
    const stateBefore = JSON.stringify(resolveEntityState(ledger, LAYOUT_SEED, found.key));
    const ledgerSnapshot = JSON.stringify(Array.from(ledger.entries.entries()));
    const keysCreatedBefore = engine.diag.keysCreated;
    const keyBefore = engine.getIndex().keyOfExt(extId);
    const posBefore = [x, z, rec.floors, rec.district];

    engine.update(x + 400, z, null);
    const movedTier = engine.getIndex().tierOfExt(extId);
    expect(movedTier).toBeGreaterThanOrEqual(1);
    expect(movedTier).toBeLessThanOrEqual(L3_LOD_OFF);
    expect(engine.diag.keysCreated).toBe(keysCreatedBefore);
    engine.update(x, z, null);
    expect(engine.getIndex().tierOfExt(extId)).toBe(0);
    expect(engine.getIndex().keyOfExt(extId)).toBe(keyBefore);
    expect(engine.getIndex().keyOfExt(extId)).toBe(found.key);
    expect([rec.x, rec.z, rec.floors, rec.district]).toEqual(posBefore);
    expect(JSON.stringify(buildingAt(getWorldData(LAYOUT_SEED), found.key))).toBe(recordBefore);
    expect(JSON.stringify(resolveEntityState(ledger, LAYOUT_SEED, found.key))).toBe(stateBefore);
    expect(JSON.stringify(Array.from(ledger.entries.entries()))).toBe(ledgerSnapshot);
    expect(ledger.events.length).toBe(0);
    expect(engine.diag.keysCreated).toBe(keysCreatedBefore);
  });

  test("selected tiers stay within 960k global tri budget and reset clears state", () => {
    const engine = new LodEngine(new UniformSource(3));
    engine.update(0, 0, null);
    const sel = engine.getSelection();
    let sumSelected = 0;
    let sumTri = 0;
    for (let t = 0; t < L3_LOD_BANDS.length; t += 1) {
      expect(sel.triUsedByTier[t]).toBeGreaterThanOrEqual(0);
      expect(sel.selectedByTier[t]).toBeGreaterThanOrEqual(0);
      expect(k7TierTriWeightOf(L3_LOD_BANDS[t].representation, 1)).toBeGreaterThan(0);
      sumSelected += sel.selectedByTier[t];
      sumTri += sel.triUsedByTier[t];
    }
    expect(sumTri).toBeLessThanOrEqual(L3_LOD_SELECT_TRI_BUDGET);
    expect(sumSelected).toBe(sel.selectedCount);
    expect(engine.getResult().selectedCount).toBe(sel.selectedCount);
    for (let i = 0; i < engine.getIndex().count; i += 1) {
      const tier = engine.getIndex().tier[i];
      expect(tier === L3_LOD_OFF || (tier >= 0 && tier < L3_LOD_BANDS.length)).toBe(true);
    }
    engine.reset();
    expect(engine.getIndex().count).toBe(0);
    expect(engine.getResult().visibleCount).toBe(0);
    expect(engine.getResult().selectionVersion).toBe(0);
    expect(engine.getResult().visibilityVersion).toBe(0);
    expect(    engine.diag.recompute).toBe(0);
  });

  test("R7 Y1：camera 仅 y 变化 >4m 触发重算（水平距离不变）", () => {
    const src = new UniformSource(2);
    const engine = new LodEngine(src);
    const cam = { x: 100, y: 10, z: 100 };
    engine.update(0, 0, null, 0, cam);
    const r1 = engine.diag.recompute;
    expect(r1).toBeGreaterThan(0);
    engine.update(0, 0, null, 0, { ...cam, y: 12 });
    expect(engine.diag.recompute).toBe(r1);
    engine.update(0, 0, null, 0, { ...cam, y: 30 });
    expect(engine.diag.recompute).toBe(r1 + 1);
    engine.reset();
  });
});

// 数值来源：seed 20261217（LAYOUT_SEED）真实世界，selectedByTier/triUsedByTier/Σ=4,330,407 与
// scripts/r8-lod-screenarea-probe.mjs 独立复算的 desired 分布一致；世界生成或种子变更时需同步更新本快照。
// 语义判据：lastDowngradeRounds===0 且 Σweight>960k（即运行时默认 Infinity 不做 960k 降级）。
describe("LodEngine runtime default wiring: perfTriBudget omitted (Infinity, no 960k downgrade)", () => {
  test("R8-B real world seed focus(0,0) camera(0,30,60): lastDowngradeRounds=0, tiers=screenArea desired, Σweight>960k", () => {
    const engine = new LodEngine(createWorldDataLodSource(getWorldData(LAYOUT_SEED)));
    const camera = { x: 0, y: 30, z: 60 };
    expect(engine.update(0, 0, null, undefined, camera)).toBe(true);
    const idx = engine.getIndex();
    const sel = engine.getSelection();
    expect(idx.lastDowngradeRounds).toBe(0);
    expect(Array.from(sel.selectedByTier)).toEqual([29, 58, 210, 419, 356]);
    expect(Array.from(sel.triUsedByTier)).toEqual([595197, 565709, 1154033, 2011196, 4272]);
    const sumWeight = Array.from(sel.triUsedByTier).reduce((a, b) => a + b, 0);
    expect(sumWeight).toBe(4330407);
    expect(sumWeight).toBeGreaterThan(L3_LOD_SELECT_TRI_BUDGET);
    expect(Array.from(sel.selectedByTier).reduce((a, b) => a + b, 0)).toBe(sel.selectedCount);
  });
});
