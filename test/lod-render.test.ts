// bug-files: demos/v3-1-1-demo/src/render/k7Build.ts demos/v3-1-1-demo/src/render/aggregateLayer.ts demos/v3-1-1-demo/src/core/destroyLedger.ts
// test-change: B2 R1 — keep-level 4 组（L1 36/L2 33/L3 25，R6 补屋顶类）+ tier3 shell + aggregate tier4
// test-change: B2b ikstomp — B5b fast-skip：unchanged 块 visits=0（second 2→0 / fourth 5→3），新增 __packSig 等价性单测（fast-skip 打包结果与原全量逐项一致）
import * as THREE from "three";
import {
  K7_LOD_DROP_PART_KINDS,
  K7_LOD_KEEP_LEVELS,
  isK7ExteriorPart,
  k7LodKeepLevelOf,
  packBatchMesh,
  collectDeadItems,
  computeBatchDeadSig,
  computeDeadSig,
} from "../src/render/k7Build";
import { replayBlockProgress } from "../src/core/k7Destroy";
import { DestroyCity } from "../src/gen/destroy/city";
import { AGGREGATE_TRIS_PER_INSTANCE, AggregateLayer } from "../src/render/aggregateLayer";
import { createLedger, applyDamageEvent, applyDirectHit, applyK7Progress, clearAll, compactLedgerEvents } from "../src/core/destroyLedger";
import { LAYOUT_SEED } from "../src/core/layout";
import { buildingGridSpecAt } from "../src/core/gridCity";
import { FLOOR_H } from "../src/gen/layout";
import { LOWPOLY_TRI, lowpolyGeometryResolution } from "../src/render/lowpoly";
import { resolveBatchGeometry as resolveGenGeometry } from "../src/gen/render/resolver";

function findRealBuildingKeys(count: number): string[] {
  const out: string[] = [];
  for (let col = 1530; col <= 1560 && out.length < count; col += 1) {
    for (let row = 1530; row <= 1560 && out.length < count; row += 1) {
      const spec = buildingGridSpecAt(LAYOUT_SEED, col, row);
      if (spec && !out.includes(spec.key)) out.push(spec.key);
    }
  }
  if (out.length < count) throw new Error("not enough real buildings near center");
  return out;
}

function buildCity(
  blocks: Array<{
    id: number;
    tier: number;
    visible: boolean;
    items: Array<{ m: THREE.Matrix4; lowKeep?: boolean; lodLevel?: number }>;
  }>,
) {
  const batch: { type: string; items: any[] } = { type: "wall", items: [] };
  const blockObjs: any[] = [];
  for (const b of blocks) {
    const items = b.items.map((raw) => {
      const it: any = {
        i: 0,
        m: raw.m,
        c: new THREE.Color(0xffffff),
        __k7Block: `b:${b.id},0`,
        __k7LodLevel: raw.lodLevel ?? (raw.lowKeep ? 1 : 0),
        __k7LodId: b.id,
      };
      batch.items.push(it);
      return it;
    });
    blockObjs.push({ __k7LodId: b.id, __k7BatchItems: { wall: items }, __tier: b.tier, __visible: b.visible });
  }
  const city: any = { batches: { wall: batch }, mats: { wall: new THREE.MeshBasicMaterial() } };
  const group = { add: () => undefined };
  return { city, group, batch, blockObjs };
}

function makeView(blockObjs: any[]) {
  return {
    tierOf: (id: number) => {
      for (const b of blockObjs) if (b.__k7LodId === id) return b.__tier;
      return 10;
    },
    visibleOf: (id: number) => {
      for (const b of blockObjs) if (b.__k7LodId === id) return b.__visible === true;
      return false;
    },
    blocks: blockObjs,
  };
}

describe("R1 keep-level 过滤规则（tier0–3，gen 数据口径）", () => {
  test("W19：slab 必丢 + 外部 spatial + 4 级 keep-level（L1 36/L2 33/L3 25；trim y>=3*FLOOR_H→0）", () => {
    expect(Array.from(K7_LOD_DROP_PART_KINDS).sort()).toEqual(["slab"]);
    expect(K7_LOD_KEEP_LEVELS.map((s) => s.size)).toEqual([0, 36, 33, 25]);
    const block = { x: 0, z: 0, floors: 3 };
    expect(isK7ExteriorPart({ x: 8.86, y: 1.5, z: 0 }, block)).toBe(true);
    expect(isK7ExteriorPart({ x: 0, y: 1.5, z: -8.86 }, block)).toBe(true);
    expect(isK7ExteriorPart({ x: 2.2, y: 1.5, z: 2.2 }, block)).toBe(false);
    expect(isK7ExteriorPart({ x: 0, y: 11.0, z: 0 }, block)).toBe(true);
    expect(isK7ExteriorPart({ x: 0, y: 10.7, z: 0 }, block)).toBe(false);

    const wall = { kind: "wall", x: 8.86, y: 1.5, z: 0 };
    const roof = { kind: "roof", x: 0, y: 11.0, z: 0 };
    expect(k7LodKeepLevelOf(wall, block, "wall")).toBe(3);
    expect(k7LodKeepLevelOf(roof, block, "roof")).toBe(3);
    expect(k7LodKeepLevelOf(roof, block, "gable")).toBe(3);
    expect(k7LodKeepLevelOf(roof, block, "hip")).toBe(3);
    expect(k7LodKeepLevelOf(wall, block, "pane")).toBe(2);
    expect(k7LodKeepLevelOf(wall, block, "glass")).toBe(2);
    expect(k7LodKeepLevelOf(wall, block, "shoji")).toBe(2);
    expect(k7LodKeepLevelOf(wall, block, "izakaya")).toBe(2);
    expect(k7LodKeepLevelOf(wall, block, "trim")).toBe(1);
    const lowTrim = { m: { elements: new Array(16).fill(0).map((_, k) => (k === 13 ? FLOOR_H * 1.5 : 0)) } };
    const highTrim = { m: { elements: new Array(16).fill(0).map((_, k) => (k === 13 ? FLOOR_H * 3 : 0)) } };
    expect(k7LodKeepLevelOf(wall, block, "trim", lowTrim)).toBe(1);
    expect(k7LodKeepLevelOf(wall, block, "trim", highTrim)).toBe(0);
    expect(k7LodKeepLevelOf(wall, block, "sign")).toBe(1);
    expect(k7LodKeepLevelOf(wall, block, "shopSigns")).toBe(1);
    expect(k7LodKeepLevelOf(wall, block, "shade")).toBe(3);
    expect(k7LodKeepLevelOf({ kind: "slab", x: 8.86, y: 1.5, z: 0 }, block, "wall")).toBe(0);
    expect(k7LodKeepLevelOf({ kind: "inner", x: 2.2, y: 1.5, z: 2.2 }, block, "wall")).toBe(0);
    expect(k7LodKeepLevelOf({ kind: "furniture", x: 2.2, y: 1.5, z: 2.2 }, block, "wall")).toBe(0);
    expect(k7LodKeepLevelOf({ kind: "fixture", x: 2.2, y: 1.5, z: 2.2 }, block, "wall")).toBe(0);
    expect(k7LodKeepLevelOf({ kind: "ramp", x: 2.2, y: 1.5, z: 2.2 }, block, "wall")).toBe(0);
  });
});


describe("A-D11 packBatchMesh tier 过滤 / hiddenSlot / 访问量", () => {
  test("C6/C10 tier1：只留 level>=1，lowLeaks=0，packed<full，hidden 指向 hiddenSlot 不伤可见槽", () => {
    const mk = (x: number) => new THREE.Matrix4().makeTranslation(x, 1, 0);
    const { city, group, batch, blockObjs } = buildCity([
      {
        id: 100,
        tier: 1,
        visible: true,
        items: [
          { m: mk(1), lowKeep: true },
          { m: mk(2), lowKeep: false },
          { m: mk(3), lowKeep: true },
          { m: mk(4), lowKeep: false },
        ],
      },
    ]);
    const view = makeView(blockObjs);
    const res = packBatchMesh(city, group, "wall", new Set(), null, view);
    expect(res).not.toBeNull();
    expect(res!.packed).toBe(2);
    expect(res!.lowDropped).toBe(2);
    expect(res!.lowLeaks).toBe(0);
    expect(res!.packed).toBeLessThan(batch.items.length);
    expect(res!.packedByTier[0]).toBe(0);
    expect(res!.packedByTier[1]).toBe(2);
    expect(res!.trisByTier[0]).toBe(0);
    expect(res!.trisByTier[1]).toBeGreaterThan(0);
    const mesh = res!.mesh;
    expect(mesh.count).toBe(2);
    expect(mesh.__capacity).toBeGreaterThan(batch.items.length);
    const dropped = batch.items[1];
    const hiddenSlot = mesh.__capacity - 1;
    expect(dropped.__k7Slot).toBe(hiddenSlot);
    expect(batch.items[3].__k7Slot).toBe(hiddenSlot);
    const before = [new THREE.Matrix4(), new THREE.Matrix4()];
    mesh.getMatrixAt(0, before[0]);
    mesh.getMatrixAt(1, before[1]);
    mesh.setMatrixAt(hiddenSlot, new THREE.Matrix4().makeScale(0, 0, 0));
    const after0 = new THREE.Matrix4();
    const after1 = new THREE.Matrix4();
    mesh.getMatrixAt(0, after0);
    mesh.getMatrixAt(1, after1);
    expect(Array.from(after0.elements)).toEqual(Array.from(before[0].elements));
    expect(Array.from(after1.elements)).toEqual(Array.from(before[1].elements));
  });

  test("C7/C9 稳态零上传；visible 块每 pack 访问，只访问 changed 隐藏块一次；tier 变化触发重写", () => {
    const mk = (x: number) => new THREE.Matrix4().makeTranslation(x, 1, 0);
    const { city, group, blockObjs } = buildCity([
      { id: 100, tier: 0, visible: true, items: [{ m: mk(1), lowKeep: true }, { m: mk(2), lowKeep: false }] },
      { id: 200, tier: 1, visible: false, items: [{ m: mk(3), lowKeep: true }, { m: mk(4), lowKeep: false }, { m: mk(5), lowKeep: true }] },
    ]);
    const view = makeView(blockObjs);
    const first = packBatchMesh(city, group, "wall", new Set(), null, view)!;
    expect(first.uploaded).toBe(true);
    expect(first.visits).toBe(2 + 3);
    expect(first.hiddenRedirects).toBe(3);
    expect(first.packed).toBe(2);
    const second = packBatchMesh(city, group, "wall", new Set(), null, view)!;
    expect(second.uploaded).toBe(false);
    expect(second.hiddenRedirects).toBe(0);
    expect(second.visits).toBe(0);
    expect(second.visits).toBeLessThanOrEqual(2);
    blockObjs[0].__tier = 1;
    const third = packBatchMesh(city, group, "wall", new Set(), null, view)!;
    expect(third.uploaded).toBe(true);
    expect(third.packed).toBe(1);
    expect(third.lowDropped).toBe(1);
    expect(third.lowLeaks).toBe(0);
    expect(third.visits).toBe(2);
    blockObjs[1].__visible = true;
    const fourth = packBatchMesh(city, group, "wall", new Set(), null, view)!;
    expect(fourth.uploaded).toBe(true);
    expect(fourth.visits).toBe(3);
    expect(fourth.packed).toBe(1 + 2);

    const mk2 = (x: number) => new THREE.Matrix4().makeTranslation(x, 1, 0);
    const c2 = buildCity([
      { id: 300, tier: 1, visible: false, items: [{ m: mk2(1), lowKeep: true }, { m: mk2(2), lowKeep: false }] },
    ]);
    for (const b of c2.blockObjs) {
      const levels: any[][] = [[], [], [], [], []];
      const dropped = [0, 0, 0, 0, 0];
      for (const it of b.__k7BatchItems.wall) {
        const lvl = it.__k7LodLevel ?? 0;
        if (lvl >= 1) levels[1].push(it);
        else dropped[1] += 1;
      }
      b.__k7BatchLodItems = { wall: levels };
      b.__k7BatchLodDropped = { wall: dropped };
    }
    const view2 = makeView(c2.blockObjs);
    packBatchMesh(c2.city, c2.group, "wall", new Set(), null, view2);
    c2.blockObjs[0].__visible = true;
    const up = packBatchMesh(c2.city, c2.group, "wall", new Set(), null, view2)!;
    expect(up.uploaded).toBe(true);
    expect(up.lowDropped).toBe(1);
  });

  test("B5b fast-skip 等价：未变块零访问复用，dead 经 __k7DeadGen 失效后缓存路径与冷路径 __packSig/矩阵一致", () => {
    const mk = (x: number) => new THREE.Matrix4().makeTranslation(x, 1, 0);
    const { city, group, batch, blockObjs } = buildCity([
      { id: 100, tier: 0, visible: true, items: [{ m: mk(1) }, { m: mk(2) }] },
      { id: 200, tier: 0, visible: true, items: [{ m: mk(3) }, { m: mk(4) }] },
    ]);
    const view = makeView(blockObjs);
    const first = packBatchMesh(city, group, "wall", new Set(), new Set(), view)!;
    expect(first.visits).toBe(4);
    const second = packBatchMesh(city, group, "wall", new Set(), new Set(), view)!;
    expect(second.visits).toBe(0);
    expect(second.uploaded).toBe(false);

    const deadItem = batch.items[0];
    const deadSet = new Set<unknown>([deadItem]);
    blockObjs[0].__k7DeadGen = 1;
    const actual = packBatchMesh(city, group, "wall", new Set(), deadSet, view)!;
    const refBatch = { type: "wall", items: batch.items.slice() };
    const refCity = { batches: { wall: refBatch }, mats: { wall: new THREE.MeshBasicMaterial() } };
    const ref = packBatchMesh(refCity, { add: () => undefined }, "wall", new Set(), deadSet, view)!;
    expect(actual.visits).toBe(2);
    expect(actual.mesh.count).toBe(3);
    expect(ref.mesh.count).toBe(3);
    expect((refBatch as any).__packSig).toBe((batch as any).__packSig);
    const actualArray = Array.from(actual.mesh.instanceMatrix.array.slice(0, actual.mesh.count * 16));
    const refArray = Array.from(ref.mesh.instanceMatrix.array.slice(0, ref.mesh.count * 16));
    expect(actualArray).toEqual(refArray);
  });
});

describe("lowLeaks 结构性后置守卫（防回归）", () => {
  test("tier1 非 level>=1 item 不进入渲染槽，lowLeaks 恒 0（过滤放宽时计数/断言必红）", () => {
    const mk = (x: number) => new THREE.Matrix4().makeTranslation(x, 1, 0);
    const { city, group, blockObjs } = buildCity([
      {
        id: 100,
        tier: 1,
        visible: true,
        items: [
          { m: mk(1), lowKeep: true },
          { m: mk(2), lowKeep: false },
          { m: mk(3), lowKeep: false },
        ],
      },
    ]);
    const res = packBatchMesh(city, group, "wall", new Set(), null, makeView(blockObjs))!;
    expect(res.lowLeaks).toBe(0);
  });
});

describe("B1 扩容（freshMesh）后隐藏块重定向 / hiddenSlot 安全", () => {
  test("隐藏块 + batch 扩容 + breakPart 写零矩阵不伤可见槽", () => {
    const mk = (x: number) => new THREE.Matrix4().makeTranslation(x, 1, 0);
    const { city, group, batch, blockObjs } = buildCity([
      {
        id: 100,
        tier: 1,
        visible: false,
        items: [
          { m: mk(1000), lowKeep: true },
          { m: mk(1001), lowKeep: true },
        ],
      },
      {
        id: 200,
        tier: 0,
        visible: true,
        items: [{ m: mk(1), lowKeep: true }],
      },
    ]);
    const view = makeView(blockObjs);
    const first = packBatchMesh(city, group, "wall", new Set(), null, view)!;
    const mesh1 = first.mesh;
    const oldHiddenSlot = mesh1.__capacity - 1;
    expect(first.packed).toBe(1);
    expect(batch.items[0].__k7Slot).toBe(oldHiddenSlot);
    expect(batch.items[1].__k7Slot).toBe(oldHiddenSlot);

    const hiddenArr: any[] = blockObjs[0].__k7BatchItems.wall;
    const visibleArr: any[] = blockObjs[1].__k7BatchItems.wall;
    for (let k = 0; k < 24; k += 1) {
      const it: any = {
        i: 0,
        m: mk(2 + k),
        c: new THREE.Color(0xffffff),
        __k7Block: "b:200,0",
        __k7LodLevel: 1,
        __k7LodId: 200,
      };
      batch.items.push(it);
      visibleArr.push(it);
    }
    const second = packBatchMesh(city, group, "wall", new Set(), null, view)!;
    const mesh2 = second.mesh;
    expect(second.uploaded).toBe(true);
    expect(mesh2).not.toBe(mesh1);
    expect(mesh2.__capacity).toBeGreaterThan(mesh1.__capacity);
    expect(second.packed).toBe(25);
    expect(oldHiddenSlot).toBeLessThan(second.packed);

    const newHiddenSlot = mesh2.__capacity - 1;
    for (const it of hiddenArr) {
      expect(it.__k7Slot).toBe(newHiddenSlot);
      expect(it.__k7Tier).toBe(-1);
    }

    const before = new THREE.Matrix4();
    mesh2.getMatrixAt(oldHiddenSlot, before);
    expect(before.elements[12]).toBeCloseTo(16, 4);
    for (const it of hiddenArr) {
      it.b.mesh.setMatrixAt(it.__k7Slot, new THREE.Matrix4().makeScale(0, 0, 0));
    }
    const after = new THREE.Matrix4();
    mesh2.getMatrixAt(oldHiddenSlot, after);
    expect(Array.from(after.elements)).toEqual(Array.from(before.elements));
  });
});

describe("TASK collapsed 跳过：tier4 aggregate 不再给塌落楼画盒", () => {
  function makeCollapseFixture() {
    const [keyA, keyB, keyC, keyD] = findRealBuildingKeys(4);
    const index: any = {
      pos: new Float32Array([0, 0, 100, 0, 0, 200, 100, 200]),
      floors: new Uint8Array([2, 3, 1, 2]),
      district: new Uint8Array([0, 1, 2, 0]),
      tier: new Uint8Array([4, 4, 4, 4]),
      extToDense: new Map([
        [1, 0],
        [2, 1],
        [3, 2],
        [4, 3],
      ]),
      keys: [keyA, keyB, keyC, keyD],
    };
    const result: any = {
      selectionVersion: 1,
      visibilityVersion: 1,
      visibleIndices: Uint32Array.from([1, 3]),
      visibleCount: 2,
      visibleByTier: Int32Array.from([0, 0, 0, 0, 2]),
      selectedByTier: Int32Array.from([0, 0, 0, 0, 2]),
      visibleTierVersion: Uint32Array.from(new Array(5).fill(1)),
    };
    const ledger = createLedger();
    return { index, result, ledger, keyB, keyD };
  }

  test("collapsed 楼被跳过：rendered 只含非塌落楼，collapsed=0/skippedCollapsed=1", () => {
    const { index, result, ledger, keyB, keyD } = makeCollapseFixture();
    const scene = new THREE.Scene();
    const agg = new AggregateLayer(scene);
    agg.applyLod(result, index, ledger.revision, ledger, LAYOUT_SEED);
    expect(agg.stats().collapsed).toBe(0);
    expect(agg.stats().skippedCollapsed).toBe(0);

    expect(applyK7Progress(ledger, LAYOUT_SEED, keyB, { failed: 0 })).not.toBeNull();
    expect(applyK7Progress(ledger, LAYOUT_SEED, keyD, { failed: 0 })).not.toBeNull();
    const revAfterDamage = ledger.revision;
    expect(revAfterDamage).toBeGreaterThan(0);
    agg.applyLod(result, index, revAfterDamage, ledger, LAYOUT_SEED);
    expect(agg.stats().collapsed).toBe(0);

    result.visibilityVersion += 1;
    result.visibleTierVersion = Uint32Array.from(new Array(5).fill(2));
    result.visibleIndices = Uint32Array.from([1, 2, 3, 4]);
    result.visibleCount = 4;
    result.visibleByTier = Int32Array.from([0, 0, 0, 0, 4]);
    agg.applyLod(result, index, revAfterDamage, ledger, LAYOUT_SEED);
    expect(agg.stats().rendered).toBe(2);
    expect(agg.stats().collapsed).toBe(0);
    expect(agg.stats().skippedCollapsed).toBe(2);
    agg.dispose();
  });
});

describe("R1 tier4 aggregate（12 tri/栋）", () => {
  test("aggregate tier4：同参二次不写，变更才 uploads+1；triangles=rendered*12", () => {
    const index: any = {
      pos: new Float32Array([0, 0, 100, 0, 0, 200]),
      floors: new Uint8Array([2, 3, 1]),
      district: new Uint8Array([0, 1, 2]),
      tier: new Uint8Array([4, 4, 4]),
      extToDense: new Map([
        [1, 0],
        [2, 1],
        [3, 2],
      ]),
      keys: ["b:1,0", "b:2,0", "b:0,1"],
    };
    const result: any = {
      selectionVersion: 1,
      visibilityVersion: 1,
      visibleIndices: Uint32Array.from([1, 2, 3]),
      visibleCount: 3,
      visibleByTier: Int32Array.from([0, 0, 0, 0, 2]),
      selectedByTier: Int32Array.from([0, 0, 0, 0, 2]),
      visibleTierVersion: Uint32Array.from(new Array(5).fill(1)),
    };
    expect(AGGREGATE_TRIS_PER_INSTANCE).toBe(12);
    const scene = new THREE.Scene();
    const agg = new AggregateLayer(scene);
    agg.applyLod(result, index, 0, null, LAYOUT_SEED);
    expect(agg.stats().rendered).toBe(3);
    expect(agg.stats().triangles).toBe(3 * 12);
    expect(agg.stats().uploads).toBe(1);
    agg.applyLod(result, index, 0, null, LAYOUT_SEED);
    expect(agg.stats().uploads).toBe(1);
    result.visibilityVersion += 1;
    result.visibleTierVersion = Uint32Array.from(new Array(5).fill(2));
    agg.applyLod(result, index, 0, null, LAYOUT_SEED);
    expect(agg.stats().uploads).toBe(2);
    agg.clear();
    expect(agg.stats().rendered).toBe(0);
    agg.dispose();
  });
});


describe("P2 destroyLedger revision（脏信号）", () => {
  test("create/apply/clear/compact 写路径均递增 revision", () => {
    const ledger = createLedger();
    expect(ledger.revision).toBe(0);
    applyK7Progress(ledger, LAYOUT_SEED, "b:1536,1536", { deadParts: ["p0"], lost: 1 });
    expect(ledger.revision).toBe(1);
    applyDamageEvent(ledger, {
      kind: "footstep",
      minX: -100,
      minZ: -100,
      maxX: 100,
      maxZ: 100,
      forceSize: 10,
      damageType: "stomp",
    });
    expect(ledger.revision).toBe(2);
    const hit = applyDirectHit(ledger, LAYOUT_SEED, "b:1536,1536", { forceSize: 1 });
    expect(hit).not.toBeNull();
    expect(ledger.revision).toBe(3);
    const beforeCompact = ledger.revision;
    for (let i = 0; i < 300; i += 1) {
      applyDamageEvent(ledger, {
        kind: "footstep",
        minX: -100,
        minZ: -100,
        maxX: 100,
        maxZ: 100,
        forceSize: 1,
        damageType: "stomp",
      });
    }
    const before = ledger.revision;
    compactLedgerEvents(ledger, LAYOUT_SEED);
    expect(ledger.revision).toBeGreaterThanOrEqual(before + 1);
    expect(ledger.revision).toBeGreaterThan(beforeCompact);
    clearAll(ledger);
    expect(ledger.revision).toBeGreaterThan(before + 1);
    expect(ledger.entries.size).toBe(0);
  });
});

describe("lowpoly roof 修复（纯数据：hip 顶点/色组/剪影）", () => {
  const triCount = (g: THREE.BufferGeometry) => {
    const idx = g.getIndex();
    return idx ? Math.floor(idx.count / 3) : Math.floor(g.getAttribute("position").count / 3);
  };
  const colorArea = (g: THREE.BufferGeometry) => {
    const pos = g.getAttribute("position");
    const col = g.getAttribute("color");
    const idx = g.getIndex();
    const n = triCount(g);
    const by = new Map<string, number>();
    let total = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < n; t += 1) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      const area = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;
      const hex = col
        ? [col.getX(i0), col.getY(i0), col.getZ(i0)]
            .map((v) => Math.max(0, Math.min(255, Math.round(v * 255))))
            .reduce((acc, v) => (acc << 8) | v, 0)
            .toString(16)
            .padStart(6, "0")
        : "none";
      by.set(hex, (by.get(hex) ?? 0) + area);
      total += area;
    }
    return { total, by };
  };
  const raster = (g: THREE.BufferGeometry, ax: number, ay: number, size = 48) => {
    const pos = g.getAttribute("position");
    const idx = g.getIndex();
    const n = triCount(g);
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    const minX = bb.min.getComponent(ax), maxX = bb.max.getComponent(ax);
    const minY = bb.min.getComponent(ay), maxY = bb.max.getComponent(ay);
    const grid = new Uint8Array(size * size);
    const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let t = 0; t < n; t += 1) {
      for (let k = 0; k < 3; k += 1) P[k].fromBufferAttribute(pos, idx ? idx.getX(t * 3 + k) : t * 3 + k);
      const pts = P.map((v) => ({
        x: (v.getComponent(ax) - minX) / Math.max(1e-9, maxX - minX),
        y: (v.getComponent(ay) - minY) / Math.max(1e-9, maxY - minY),
      }));
      const d = (pts[1].y - pts[2].y) * (pts[0].x - pts[2].x) + (pts[2].x - pts[1].x) * (pts[0].y - pts[2].y);
      if (Math.abs(d) < 1e-12) continue;
      for (let gy = 0; gy < size; gy += 1) {
        for (let gx = 0; gx < size; gx += 1) {
          const x = (gx + 0.5) / size, y = (gy + 0.5) / size;
          const w0 = ((pts[1].y - pts[2].y) * (x - pts[2].x) + (pts[2].x - pts[1].x) * (y - pts[2].y)) / d;
          const w1 = ((pts[2].y - pts[0].y) * (x - pts[2].x) + (pts[0].x - pts[2].x) * (y - pts[2].y)) / d;
          const w2 = 1 - w0 - w1;
          if (w0 >= -0.001 && w1 >= -0.001 && w2 >= -0.001) grid[gy * size + gx] = 1;
        }
      }
    }
    return grid;
  };
  const iou = (a: Uint8Array, b: Uint8Array) => {
    let inter = 0, union = 0;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] && b[i]) inter += 1;
      if (a[i] || b[i]) union += 1;
    }
    return union > 0 ? inter / union : 0;
  };

  test("hip 6 tri：最高点=(0,1.036,0)、法线 ny>0.5、剪影 IoU>=0.75、面积比 0.7..1.3、主色/橙色占比", () => {
    const batch = { items: [{ i: 0 }] };
    const low = lowpolyGeometryResolution("hip", batch)!.geometry;
    const old = resolveGenGeometry("hip", batch as any).geometry;
    expect(LOWPOLY_TRI.hip).toBe(48);
    expect(triCount(low)).toBe(48);
    const pos = low.getAttribute("position");
    const maxY = [...Array(pos.count).keys()].reduce((m, i) => Math.max(m, pos.getY(i)), -Infinity);
    expect(maxY).toBeCloseTo(1.036, 2);
    let apexCount = 0;
    for (let i = 0; i < pos.count; i += 1) {
      if (Math.abs(pos.getX(i)) < 1e-4 && Math.abs(pos.getZ(i)) < 1e-4 && Math.abs(pos.getY(i) - 1.036) <= 0.02) apexCount += 1;
    }
    expect(apexCount).toBeGreaterThan(0);
    const norm = low.getAttribute("normal");
    for (let i = 0; i < norm.count; i += 1) expect(norm.getY(i)).toBeGreaterThan(0.5);
    expect(iou(raster(old, 0, 1), raster(low, 0, 1))).toBeGreaterThanOrEqual(0.75);
    expect(iou(raster(old, 2, 1), raster(low, 2, 1))).toBeGreaterThanOrEqual(0.75);
    const oa = colorArea(old), la = colorArea(low);
    const ratio = la.total / oa.total;
    expect(ratio).toBeGreaterThanOrEqual(0.7);
    expect(ratio).toBeLessThanOrEqual(1.3);
    const sortedOld = [...oa.by.entries()].sort((x, y) => y[1] - x[1]);
    const sortedLow = [...la.by.entries()].sort((x, y) => y[1] - x[1]);
    expect(sortedLow[0][0]).toBe(sortedOld[0][0]);
    expect((la.by.get("e98019") ?? 0) / la.total).toBeLessThanOrEqual(0.1);
    expect(la.by.size).toBeLessThanOrEqual(oa.by.size);
  });

  test("snowPeak design tri 同步 30；canopy/chochin/torii 使用旧面积主色分组", () => {
    expect(LOWPOLY_TRI.snowPeak).toBe(30);
    const batch = { items: [{ i: 0 }] };
    for (const type of ["canopy", "chochin", "torii", "gable"]) {
      const low = lowpolyGeometryResolution(type, batch)!.geometry;
      const old = resolveGenGeometry(type, batch as any).geometry;
      expect(triCount(low)).toBe(LOWPOLY_TRI[type]);
      const lc = colorArea(low);
      const oc = colorArea(old);
      expect(lc.by.size).toBeLessThanOrEqual(oc.by.size);
      const lowMain = [...lc.by.entries()].sort((x, y) => y[1] - x[1])[0][0];
      const oldTop2 = [...oc.by.entries()].sort((x, y) => y[1] - x[1]).slice(0, 2).map((e) => e[0]);
      expect(oldTop2).toContain(lowMain);
    }
  });
});

describe("B2 增量 LOD pack（C：等价/回退/上传 ranges/访问上界）", () => {
  interface IncDef {
    id: number;
    items: Array<{ lvl: number; color?: number }>;
    type?: string;
  }
  interface IncTier {
    tier: number;
    visible: boolean;
  }
  function buildIncCity(defs: IncDef[], type = "wall") {
    const batch: any = { type, items: [] };
    const blocks: any[] = [];
    for (const d of defs) {
      const items = d.items.map((raw, idx) => {
        const it: any = {
          i: batch.items.length,
          m: new THREE.Matrix4().makeTranslation(d.id * 100 + idx, 1, 0),
          c: new THREE.Color(raw.color ?? 0xffffff),
          __k7Block: `b:${d.id},0`,
          __k7LodLevel: raw.lvl,
          __k7LodId: d.id,
        };
        batch.items.push(it);
        return it;
      });
      const levels: any[][] = [[], [], [], [], []];
      const dropped = [0, 0, 0, 0, 0];
      for (const it of items) {
        for (let t = 1; t < 4; t += 1) {
          if (it.__k7LodLevel >= t) levels[t].push(it);
          else dropped[t] += 1;
        }
      }
      blocks.push({
        __k7Key: `b:${d.id},0`,
        __k7LodId: d.id,
        __k7BatchItems: { [type]: items },
        __k7BatchLodItems: { [type]: levels },
        __k7BatchLodDropped: { [type]: dropped },
      });
    }
    const city: any = { batches: { [type]: batch }, mats: { [type]: new THREE.MeshBasicMaterial() } };
    return { city, group: { add: () => undefined }, batch, blocks };
  }
  function incView(blocks: any[], tiers: Map<number, IncTier>, incremental: boolean) {
    return {
      blocks,
      incremental,
      tierOf: (id: number) => tiers.get(id)?.tier ?? 10,
      visibleOf: (id: number) => tiers.get(id)?.visible === true,
    };
  }
  function matrixSet(batch: any, res: any): string[] {
    const out: string[] = [];
    const m = new THREE.Matrix4();
    for (let s = 0; s < res.packed; s += 1) {
      res.mesh.getMatrixAt(s, m);
      out.push(Array.from(m.elements).map((v) => v.toFixed(3)).join(","));
    }
    return out.sort();
  }

  test("tier0→3→1→0 + hidden/visible：可见集合/统计/hiddenSlot/渲染矩阵与 full 等价", () => {
    const defs: IncDef[] = [
      { id: 1, items: [{ lvl: 3, color: 0xff0000 }, { lvl: 2, color: 0x00ff00 }, { lvl: 0 }] },
      { id: 2, items: [{ lvl: 1, color: 0x0000ff }, { lvl: 3, color: 0xffff00 }] },
      { id: 3, items: [{ lvl: 2, color: 0x00ffff }, { lvl: 0, color: 0xff00ff }] },
    ];
    const inc = buildIncCity(defs);
    const ref = buildIncCity(defs);
    const incTiers = new Map<number, IncTier>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 0, visible: true }],
      [3, { tier: 0, visible: false }],
    ]);
    const firstInc = packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, incTiers, false))!;
    expect(firstInc.incremental).toBe(false);
    const steps: Array<Map<number, IncTier>> = [
      new Map([
        [1, { tier: 3, visible: true }],
        [2, { tier: 1, visible: true }],
        [3, { tier: 2, visible: true }],
      ]),
      new Map([
        [1, { tier: 1, visible: false }],
        [2, { tier: 3, visible: true }],
        [3, { tier: 0, visible: true }],
      ]),
      new Map([
        [1, { tier: 0, visible: true }],
        [2, { tier: 2, visible: false }],
        [3, { tier: 3, visible: true }],
      ]),
    ];
    for (const step of steps) {
      for (const [k, v] of step) incTiers.set(k, v);
      const incRes = packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, incTiers, true))!;
      expect(incRes.incremental).toBe(true);
      const refRes = packBatchMesh(ref.city, ref.group, "wall", new Set(), null, incView(ref.blocks, step, false))!;
      expect(incRes.packed).toBe(refRes.packed);
      expect(incRes.hidden).toBe(refRes.hidden);
      expect(incRes.culled).toBe(refRes.culled);
      expect(incRes.lowDropped).toBe(refRes.lowDropped);
      expect(incRes.lowLeaks).toBe(0);
      expect(incRes.packedByTier).toEqual(refRes.packedByTier);
      expect(incRes.trisByTier).toEqual(refRes.trisByTier);
      expect(matrixSet(inc.batch, incRes)).toEqual(matrixSet(ref.batch, refRes));
      expect(incRes.visits).toBeLessThanOrEqual(incRes.visitBound * 2);
      const hiddenSlot = incRes.mesh.__capacity - 1;
      for (const it of inc.batch.items) {
        if (it.__k7Tier === -1) expect(it.__k7Slot).toBe(hiddenSlot);
        else {
          expect(it.__k7Slot).toBeGreaterThanOrEqual(0);
          expect(it.__k7Slot).toBeLessThan(incRes.packed);
          expect(inc.batch.__visibleItems[it.__k7Slot]).toBe(it);
        }
      }
    }
  });

  test("访问上界=changed block(旧档列表+新档列表)；稳态增量 0 visits/0 上传；只上传改动槽位 ranges", () => {
    const defs: IncDef[] = [
      { id: 10, items: [{ lvl: 1 }, { lvl: 0 }, { lvl: 2 }] },
      { id: 20, items: [{ lvl: 2 }, { lvl: 3 }] },
    ];
    const inc = buildIncCity(defs);
    const tiers = new Map<number, IncTier>([
      [10, { tier: 0, visible: true }],
      [20, { tier: 2, visible: true }],
    ]);
    packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, tiers, false));
    tiers.set(10, { tier: 1, visible: true });
    const res = packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, tiers, true))!;
    expect(res.incremental).toBe(true);
    expect(res.visitBound).toBe(3 + 2);
    expect(res.visits).toBeGreaterThan(0);
    expect(res.visits).toBeLessThanOrEqual(res.visitBound * 2);
    expect(res.uploaded).toBe(true);
    expect(res.changedSlots).toBe(1);
    const ranges = res.mesh.instanceMatrix.updateRanges as Array<{ start: number; count: number }>;
    expect(ranges.length).toBe(1);
    expect(ranges[0].start).toBe(16);
    expect(ranges[0].count).toBe(16);
    const steady = packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, tiers, true))!;
    expect(steady.incremental).toBe(true);
    expect(steady.visits).toBe(0);
    expect(steady.uploaded).toBe(false);
    expect(steady.changedSlots).toBe(0);
  });

  test("回退全量：缺 __visibleItems/__lodBlockState/__packedByTier / dead / slotRev 变化 / 容量/items 变化 / freshMesh / atlas", () => {
    const defs: IncDef[] = [{ id: 1, items: [{ lvl: 2 }, { lvl: 0 }] }];
    const fresh = buildIncCity(defs);
    const tiers = new Map<number, IncTier>([[1, { tier: 0, visible: true }]]);
    const r0 = packBatchMesh(fresh.city, fresh.group, "wall", new Set(), null, incView(fresh.blocks, tiers, true))!;
    expect(r0.incremental).toBe(false);

    const incMissingVisible = buildIncCity(defs);
    packBatchMesh(incMissingVisible.city, incMissingVisible.group, "wall", new Set(), null, incView(incMissingVisible.blocks, tiers, false));
    delete incMissingVisible.batch.__visibleItems;
    tiers.set(1, { tier: 1, visible: true });
    const rMissingVisible = packBatchMesh(
      incMissingVisible.city,
      incMissingVisible.group,
      "wall",
      new Set(),
      null,
      incView(incMissingVisible.blocks, tiers, true),
    )!;
    expect(rMissingVisible.incremental).toBe(false);

    const incMissingState = buildIncCity(defs);
    packBatchMesh(incMissingState.city, incMissingState.group, "wall", new Set(), null, incView(incMissingState.blocks, tiers, false));
    delete incMissingState.batch.__lodBlockState;
    const rMissingState = packBatchMesh(
      incMissingState.city,
      incMissingState.group,
      "wall",
      new Set(),
      null,
      incView(incMissingState.blocks, tiers, true),
    )!;
    expect(rMissingState.incremental).toBe(false);

    const incMissingTierArr = buildIncCity(defs);
    packBatchMesh(incMissingTierArr.city, incMissingTierArr.group, "wall", new Set(), null, incView(incMissingTierArr.blocks, tiers, false));
    delete incMissingTierArr.batch.__packedByTier;
    const rMissingTierArr = packBatchMesh(
      incMissingTierArr.city,
      incMissingTierArr.group,
      "wall",
      new Set(),
      null,
      incView(incMissingTierArr.blocks, tiers, true),
    )!;
    expect(rMissingTierArr.incremental).toBe(false);

    const inc = buildIncCity(defs);
    packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, tiers, false));
    const deadSet = new Set<any>([inc.batch.items[0]]);
    const rDead = packBatchMesh(inc.city, inc.group, "wall", new Set(), deadSet, incView(inc.blocks, tiers, true))!;
    expect(rDead.incremental).toBe(false);

    inc.batch.__slotRev = (inc.batch.__slotRev ?? 0) + 1;
    const rSlotRev = packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, tiers, true))!;
    expect(rSlotRev.incremental).toBe(false);

    const inc2 = buildIncCity(defs);
    packBatchMesh(inc2.city, inc2.group, "wall", new Set(), null, incView(inc2.blocks, tiers, false));
    inc2.batch.items.push({ i: 2, m: new THREE.Matrix4(), c: new THREE.Color(0xffffff), __k7Block: "b:2,0", __k7LodLevel: 1, __k7LodId: 2 });
    const rItems = packBatchMesh(inc2.city, inc2.group, "wall", new Set(), null, incView(inc2.blocks, tiers, true))!;
    expect(rItems.incremental).toBe(false);

    const inc3 = buildIncCity(defs);
    packBatchMesh(inc3.city, inc3.group, "wall", new Set(), null, incView(inc3.blocks, tiers, false));
    delete inc3.batch.mesh;
    const rFresh = packBatchMesh(inc3.city, inc3.group, "wall", new Set(), null, incView(inc3.blocks, tiers, true))!;
    expect(rFresh.incremental).toBe(false);

    const atlasDefs: IncDef[] = [{ id: 7, type: "jpLogo", items: [{ lvl: 2 }, { lvl: 1 }] }];
    const atlas = buildIncCity(atlasDefs, "jpLogo");
    const atlasTiers = new Map<number, IncTier>([[7, { tier: 0, visible: true }]]);
    packBatchMesh(atlas.city, atlas.group, "jpLogo", new Set(), null, incView(atlas.blocks, atlasTiers, false));
    atlasTiers.set(7, { tier: 1, visible: true });
    const rAtlas = packBatchMesh(atlas.city, atlas.group, "jpLogo", new Set(), null, incView(atlas.blocks, atlasTiers, true))!;
    expect(rAtlas.incremental).toBe(false);
  });

  test("增量→full→增量 交替（slotRev 结构变更强制 full 后增量资格恢复）", () => {
    const defs: IncDef[] = [
      { id: 1, items: [{ lvl: 3 }, { lvl: 0 }] },
      { id: 2, items: [{ lvl: 2 }, { lvl: 1 }] },
    ];
    const inc = buildIncCity(defs);
    const tiers = new Map<number, IncTier>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 1, visible: true }],
    ]);
    const r0 = packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, tiers, true))!;
    expect(r0.incremental).toBe(false);
    tiers.set(1, { tier: 2, visible: true });
    const r1 = packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, tiers, true))!;
    expect(r1.incremental).toBe(true);
    inc.batch.__slotRev = (inc.batch.__slotRev ?? 0) + 1;
    const r2 = packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, tiers, true))!;
    expect(r2.incremental).toBe(false);
    tiers.set(2, { tier: 0, visible: true });
    const r3 = packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, tiers, true))!;
    expect(r3.incremental).toBe(true);
    expect(r3.visits).toBeLessThanOrEqual(r3.visitBound * 2);
  });

  test("deadSig 64-bit 键：同集顺序无关增量命中；不同集同长度必回退 full 且与 full 等价", () => {
    const defs: IncDef[] = [
      { id: 1, items: [{ lvl: 3 }, { lvl: 2 }, { lvl: 1 }, { lvl: 0 }] },
      { id: 2, items: [{ lvl: 2 }, { lvl: 1 }, { lvl: 0 }] },
    ];
    const inc = buildIncCity(defs);
    const tiers = new Map<number, IncTier>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 0, visible: true }],
    ]);
    const base = packBatchMesh(inc.city, inc.group, "wall", new Set(), null, incView(inc.blocks, tiers, true))!;
    expect(base.incremental).toBe(false);

    const deadA = new Set<any>([inc.batch.items[0], inc.batch.items[2]]);
    const rA = packBatchMesh(inc.city, inc.group, "wall", new Set(), deadA, incView(inc.blocks, tiers, true))!;
    expect(rA.incremental).toBe(false);

    // 同集（新 Set、反向插入顺序）→ 排序后签名一致 → 增量命中
    const deadSame = new Set<any>([inc.batch.items[2], inc.batch.items[0]]);
    tiers.set(1, { tier: 1, visible: true });
    const rSame = packBatchMesh(inc.city, inc.group, "wall", new Set(), deadSame, incView(inc.blocks, tiers, true))!;
    expect(rSame.incremental).toBe(true);

    // 不同集同长度（换 1 个 id）→ 签名变 → 回退 full
    const deadB = new Set<any>([inc.batch.items[0], inc.batch.items[1]]);
    tiers.set(1, { tier: 2, visible: true });
    const rB = packBatchMesh(inc.city, inc.group, "wall", new Set(), deadB, incView(inc.blocks, tiers, true))!;
    expect(rB.incremental).toBe(false);

    const ref = buildIncCity(defs);
    const refTiers = new Map<number, IncTier>([
      [1, { tier: 2, visible: true }],
      [2, { tier: 0, visible: true }],
    ]);
    const refDead = new Set<any>([ref.batch.items[0], ref.batch.items[1]]);
    const refRes = packBatchMesh(ref.city, ref.group, "wall", new Set(), refDead, incView(ref.blocks, refTiers, true))!;
    expect(rB.packed).toBe(refRes.packed);
    expect(rB.hidden).toBe(refRes.hidden);
    expect(rB.lowDropped).toBe(refRes.lowDropped);
    expect(rB.packedByTier).toEqual(refRes.packedByTier);
    expect(matrixSet(inc.batch, rB)).toEqual(matrixSet(ref.batch, refRes));
  });

  test("per-batch deadSig 隔离：异 batch 死集变本 batch 仍增量；同 batch 死集变回退 full 且与 full 等价", () => {
    const defs: IncDef[] = [
      { id: 1, items: [{ lvl: 2 }, { lvl: 1 }] },
      { id: 2, items: [{ lvl: 2 }, { lvl: 0 }] },
    ];
    const inc = buildIncCity(defs);
    const tileBatch: any = { type: "tile", items: [] };
    const tileItem: any = {
      i: 0,
      m: new THREE.Matrix4().makeTranslation(500, 1, 0),
      c: new THREE.Color(0xffffff),
      __k7Block: "b:3,0",
      __k7LodLevel: 1,
      __k7LodId: 3,
      b: tileBatch,
    };
    tileBatch.items.push(tileItem);
    const tileBlock: any = {
      __k7Key: "b:3,0",
      __k7LodId: 3,
      __k7BatchItems: { tile: [tileItem] },
      __k7BatchLodItems: { tile: [[], [tileItem], [], [], []] },
      __k7BatchLodDropped: { tile: [0, 0, 0, 0, 0] },
    };
    inc.city.__k7DeadVer = 0;
    inc.city.batches.tile = tileBatch;
    inc.city.mats.tile = new THREE.MeshBasicMaterial();
    const blocks = [...inc.blocks, tileBlock];
    const tiers = new Map<number, IncTier>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 0, visible: true }],
      [3, { tier: 0, visible: true }],
    ]);
    const view = (incremental: boolean) => incView(blocks, tiers, incremental);
    expect(packBatchMesh(inc.city, inc.group, "wall", new Set(), null, view(false))!.incremental).toBe(false);
    expect(packBatchMesh(inc.city, inc.group, "tile", new Set(), null, view(false))!.incremental).toBe(false);

    // 异 batch 死集未变（版本变但本 batch 签名重算后仍相同）→ tile 仍增量
    inc.city.__k7DeadVer = 1;
    tiers.set(3, { tier: 1, visible: true });
    expect(packBatchMesh(inc.city, inc.group, "tile", new Set(), null, view(true))!.incremental).toBe(true);

    // 同 batch 死集变 + 版本 bump → 回退 full 且与 fresh full 等价
    inc.city.__k7DeadVer = 2;
    const deadWall = new Set<any>([inc.batch.items[0]]);
    tiers.set(1, { tier: 1, visible: true });
    const wall1 = packBatchMesh(inc.city, inc.group, "wall", new Set(), deadWall, view(true))!;
    expect(wall1.incremental).toBe(false);
    expect(computeBatchDeadSig(tileBatch, deadWall)).toBe("");
    expect(computeDeadSig(deadWall)).not.toBe(computeDeadSig(new Set<any>([inc.batch.items[1]])));
    expect(computeDeadSig(deadWall)).toBe(computeDeadSig(new Set<any>([inc.batch.items[0]])));

    const ref = buildIncCity(defs);
    const refTiers = new Map<number, IncTier>([
      [1, { tier: 1, visible: true }],
      [2, { tier: 0, visible: true }],
    ]);
    const refDead = new Set<any>([ref.batch.items[0]]);
    const refRes = packBatchMesh(ref.city, ref.group, "wall", new Set(), refDead, incView(ref.blocks, refTiers, false))!;
    expect(wall1.packed).toBe(refRes.packed);
    expect(wall1.hidden).toBe(refRes.hidden);
    expect(wall1.packedByTier).toEqual(refRes.packedByTier);
    expect(wall1.trisByTier).toEqual(refRes.trisByTier);
    expect(matrixSet(inc.batch, wall1)).toEqual(matrixSet(ref.batch, refRes));
  });

  test("dead 版本：breakPart/reset bump；replayBlockProgress 返回死集变更数", () => {
    const city: any = new DestroyCity({ add() {}, remove() {} } as any, "bay");
    const batch: any = { items: [], __slotRev: 0, packed: false };
    const item: any = { b: batch, i: 0, m: new THREE.Matrix4() };
    const block: any = { parts: [], failed: 0, __k7DeadGen: 0, layers: [], tiles: [] };
    const part: any = { id: 0, kind: "wall", dead: false, fell: false, items: [item], b: block };
    block.parts.push(part);
    city.parts.push(part);
    const v0 = city.__k7DeadVer;
    expect(v0).toBe(0);
    city.breakPart(part, false);
    expect(part.dead).toBe(true);
    expect(city.__k7DeadVer).toBe(v0 + 1);
    city.reset();
    expect(part.dead).toBe(false);
    expect(city.__k7DeadVer).toBe(v0 + 2);
    city.reset();
    expect(city.__k7DeadVer).toBe(v0 + 2);

    const replayBlock: any = { parts: [{ id: 0, kind: "wall", dead: false }], layers: [], tiles: [] };
    expect(replayBlockProgress(replayBlock, { deadParts: ["p:0:wall"] })).toBe(1);
    expect(replayBlock.parts[0].dead).toBe(true);
  });

  test("held：allDead 未 done 不入 deadSig，done 退休后入签名", () => {
    const part: any = { dead: true, b: null, items: [{ id: "x" }] };
    const block: any = { parts: [part], failed: 1 };
    part.b = block;
    const item = part.items[0];
    const batch: any = { items: [item] };
    item.b = batch;
    const city: any = { parts: [part] };
    const pending = [{ b: block, f: 0, after: 1, pieces: [] }];
    expect(collectDeadItems(city, pending)).toBeNull();
    expect(computeBatchDeadSig(batch, collectDeadItems(city, pending))).toBe("");
    block.failed = 0;
    const deadNow = collectDeadItems(city, []);
    expect(deadNow?.has(item)).toBe(true);
    expect(computeBatchDeadSig(batch, deadNow)).not.toBe("");
  });
});
