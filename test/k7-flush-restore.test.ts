// C1-fix B1/B2 + C1-r3 收口：restoreCachedBlock 重挂去重 + flushRemovedBlocks 消费即删 + cap/rubble/desired/sign 覆盖
// test-change: B2b ikstomp — 绿5 sign 初始化改调 updateSignStatsFor([keyA,keyB])（A5 已移除全量 recomputeSignStats，保留断言语义：首招牌色/退出后次色与 signStats 一致）
// bug-files: demos/v3-1-1-demo/src/render/k7TileHost.ts
import { K7Layer } from "../src/render/k7Layer";
import {
  K7TileHost,
  clearGlobalK7BlockCache,
  getK7BlockCacheCap,
  globalBlockCacheEvictions,
  globalBlockCacheSize,
  setK7BlockCacheCapForTest,
} from "../src/render/k7TileHost";
import { signStats } from "../src/core/sign";
import { LAYOUT_SEED } from "../src/core/layout";
import { lodExtIdOf } from "../src/core/lodPlan";
import { windowBlockSpecAt } from "../src/core/l3Window";
import { DEFAULT_RUBBLE_LIMIT } from "../src/core/rubbleLimit";
import * as THREE from "three";
import { collectDeadItems, computeBatchDeadSig, packBatchMesh } from "../src/render/k7Build";
import { createLedger, applyK7Progress } from "../src/core/destroyLedger";

function findBuildingCell(): { col: number; row: number } {
  for (let col = 1530; col < 1580; col += 1) {
    for (let row = 1530; row < 1580; row += 1) {
      if (windowBlockSpecAt(LAYOUT_SEED, col, row)) return { col, row };
    }
  }
  throw new Error("no building cell found");
}

function makeStubHost(active: boolean): any {
  return {
    tx: 9999,
    tz: 9999,
    activeCount: active ? 1 : 0,
    idleFrames: 0,
    liveBatchCount: 0,
    dirtyBatchPackTotal: 0,
    destroyedCells: new Set<string>(),
    limits: [] as number[],
    setRubbleLimit(limit: number) {
      this.limits.push(limit);
    },
    hasPendingDirty: () => false,
    hasFullDirty: () => false,
    hasIncrementalDirty: () => false,
    pendingDirtyForBlock: () => false,
    packedTierOf: () => null,
    packedSeqOf: () => 0,
    accountSkippedBatches: () => undefined,
    setLodView: () => undefined,
    markLodDirtyForKeys: () => undefined,
    finishBatch: () => 0,
  };
}

function makeStubLayer(activeFlags: boolean[]): any {
  const layer: any = Object.create(K7Layer.prototype);
  const hosts = new Map<string, any>();
  activeFlags.forEach((active, i) => hosts.set(`fake-${i}`, makeStubHost(active)));
  Object.assign(layer, {
    hosts,
    hostByKey: new Map<string, any>(),
    activeKeySet: new Set<string>(),
    specByKey: new Map<string, unknown>(),
    desiredHostedKeys: new Set<string>(),
    deferredHostCapKeys: new Map<string, number>(),
    pendingSelOps: new Map<string, unknown>(),
    selOpsScratch: [],
    pendingLanding: new Map<string, unknown>(),
    frameSeq: 0,
    tierLandedCount: 0,
    maxTierLandingFrames: 0,
    maxRepackLandingFrames: 0,
    maxMountLandingFrames: 0,
    lastSettledMaxTierLandingFrames: 0,
    lastSettledMaxRepackLandingFrames: 0,
    lastSettledMaxMountLandingFrames: 0,
    worstSettledMaxTierLandingFrames: 0,
    worstSettledMaxRepackLandingFrames: 0,
    worstSettledMaxMountLandingFrames: 0,
    episodeLandedCount: 0,
    pendingVisKeys: new Set<string>(),
    destroyedCells: new Set<string>(),
    sharedAssets: null,
    ledger: null,
    seed: LAYOUT_SEED,
    lastSelectionVersion: -1,
    lastVisibilityVersion: 0,
    lastFocusX: 0,
    lastFocusZ: 0,
    visQuietFrames: 0,
    batchesTotal: 0,
    packTick: 0,
    selOpsApplied: 0,
    maxSelOpsPerFrame: 0,
    tierChangeCount: 0,
    repackBudgetOverruns: 0,
    maxDirtyBatchPacksPerFrame: 0,
    hostCapDrops: 0,
    hostCapWarned: false,
    lastSelectionKeyMismatch: 0,
    rubbleLimit: DEFAULT_RUBBLE_LIMIT,
    rubbleIntensity: 0.5,
    signCache: null,
    signCacheKey: -1,
    mountCalls: 0,
    unmountCalls: 0,
    lastBuildMs: 0,
  });
  return layer;
}

describe("R9-P6 C1-fix K7TileHost 卸载/重挂账本与 flush 泄漏", () => {
  test("B1 restoreCachedBlock 在 pending flush 未落地时重挂不产生 batch.items 重复且保留项保序", () => {
    const proto = K7TileHost.prototype as unknown as {
      restoreCachedBlock: (this: unknown, cached: unknown, key: string, entry: unknown) => void;
    };
    const otherItem: any = { b: null, i: 0 };
    const otherItem2: any = { b: null, i: 0 };
    const itemA: any = { b: null, i: 0 };
    const itemB: any = { b: null, i: 0 };
    const list = [itemA, itemB];
    const batch: any = { type: "trim", local: false, items: [otherItem, itemA, otherItem2, itemB] };
    const block: any = { parts: [], __k7BatchItems: { trim: list } };
    const host: any = {
      pendingRemovedBlocks: [block],
      pendingFlushRemoved: new Set([itemA, itemB]),
      pendingFlushTypes: new Set(["trim"]),
      city: { parts: [], batches: { trim: batch } },
      registerBlock: () => undefined,
      markBlockBatchDirty: () => undefined,
    };
    proto.restoreCachedBlock.call(host, { block, spec: {}, specSig: "" }, "b:1,1", {} as unknown);
    const duplicated = batch.items.filter((it: any) => block.__k7BatchItems.trim.includes(it)).length;
    expect(duplicated).toBe(list.length);
    expect(batch.items.length).toBe(list.length + 2);
    expect(batch.items.includes(otherItem)).toBe(true);
    expect(batch.items.indexOf(otherItem)).toBeLessThan(batch.items.indexOf(otherItem2));
    expect(batch.items.indexOf(otherItem2)).toBeLessThan(batch.items.indexOf(list[0]));
    expect(batch.items.indexOf(list[0])).toBeLessThan(batch.items.indexOf(list[1]));
    expect(new Set(batch.items).size).toBe(batch.items.length);
    expect(host.pendingRemovedBlocks.length).toBe(0);
    expect(host.pendingFlushRemoved.has(itemA)).toBe(false);
  });

  test("B2 flushRemovedBlocks 按类型消费后从 pendingFlushRemoved 删除已处理项", () => {
    const proto = K7TileHost.prototype as unknown as {
      flushRemovedBlocks: (this: unknown, limit: number) => void;
    };
    const batches: Record<string, any> = {};
    const types = new Set<string>();
    const removed = new Set<any>();
    for (let i = 0; i < 10; i += 1) {
      const type = `t${i}`;
      const item: any = { b: null, i: 0 };
      batches[type] = { type, items: [item] };
      types.add(type);
      removed.add(item);
    }
    const host: any = {
      city: { batches, parts: [] },
      pendingRemovedBlocks: [],
      pendingFlushTypes: types,
      pendingFlushRemoved: removed,
      removeItemVisits: 0,
      tombstoneCount: 0,
      compactPartsVisits: 0,
    };
    const sizes: number[] = [];
    for (let frame = 0; frame < 10; frame += 1) {
      proto.flushRemovedBlocks.call(host, 1);
      sizes.push(host.pendingFlushRemoved.size);
    }
    expect(sizes.slice(0, 9)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(sizes[9]).toBe(0);
    expect(host.pendingFlushTypes.size).toBe(0);
    for (let i = 0; i < 10; i += 1) expect(batches[`t${i}`].items.length).toBe(0);
  });

  test("C1-r3 B2 边界：limit<0 fullDrain 全量清项并清空 pending", () => {
    const proto = K7TileHost.prototype as unknown as {
      flushRemovedBlocks: (this: unknown, limit: number) => void;
    };
    const i1a: any = { b: null, i: 0 };
    const i1b: any = { b: null, i: 1 };
    const i2: any = { b: null, i: 2 };
    const batches: Record<string, any> = {
      t1: { type: "t1", items: [i1a, i1b] },
      t2: { type: "t2", items: [i2] },
    };
    const host: any = {
      city: { batches, parts: [] },
      pendingRemovedBlocks: [{ parts: [] }],
      pendingFlushTypes: new Set(["t1", "t2"]),
      pendingFlushRemoved: new Set<any>([i1a, i1b, i2]),
      removeItemVisits: 0,
      tombstoneCount: 0,
      compactPartsVisits: 0,
    };
    proto.flushRemovedBlocks.call(host, -1);
    expect(host.pendingFlushRemoved.size).toBe(0);
    expect(host.pendingFlushTypes.size).toBe(0);
    expect(host.pendingRemovedBlocks.length).toBe(0);
    expect(batches.t1.items.length).toBe(0);
    expect(batches.t2.items.length).toBe(0);
  });

  test("C1-r3 B2 边界：pending type 对应 batch 缺失时跳过且不提前清空其他类型", () => {
    const proto = K7TileHost.prototype as unknown as {
      flushRemovedBlocks: (this: unknown, limit: number) => void;
    };
    const ghostItem: any = { b: null, i: 0 };
    const liveItem: any = { b: null, i: 1 };
    const batches: Record<string, any> = { t1: { type: "t1", items: [liveItem] } };
    const host: any = {
      city: { batches, parts: [] },
      pendingRemovedBlocks: [],
      pendingFlushTypes: new Set(["ghost", "t1"]),
      pendingFlushRemoved: new Set<any>([ghostItem, liveItem]),
      removeItemVisits: 0,
      tombstoneCount: 0,
      compactPartsVisits: 0,
    };
    proto.flushRemovedBlocks.call(host, 1);
    expect([...host.pendingFlushTypes]).toEqual(["t1"]);
    expect(host.pendingFlushRemoved.has(ghostItem)).toBe(true);
    expect(host.pendingFlushRemoved.size).toBe(2);
    expect(batches.t1.items.length).toBe(1);
    expect(batches.ghost).toBeUndefined();
    proto.flushRemovedBlocks.call(host, 1);
    expect(host.pendingFlushTypes.size).toBe(0);
    expect(host.pendingFlushRemoved.size).toBe(0);
    expect(batches.t1.items.length).toBe(0);
  });

  test("C1-r3 B2 边界：多 type 且 limit=1 仅消费已处理类型的 pending 项（未处理类型保留）", () => {
    const proto = K7TileHost.prototype as unknown as {
      flushRemovedBlocks: (this: unknown, limit: number) => void;
    };
    const i1a: any = { b: null, i: 0 };
    const i1b: any = { b: null, i: 1 };
    const i2: any = { b: null, i: 2 };
    const batches: Record<string, any> = {
      t1: { type: "t1", items: [i1a, i1b] },
      t2: { type: "t2", items: [i2] },
    };
    const host: any = {
      city: { batches, parts: [] },
      pendingRemovedBlocks: [],
      pendingFlushTypes: new Set(["t1", "t2"]),
      pendingFlushRemoved: new Set<any>([i1a, i1b, i2]),
      removeItemVisits: 0,
      tombstoneCount: 0,
      compactPartsVisits: 0,
    };
    proto.flushRemovedBlocks.call(host, 1);
    expect(batches.t1.items.length).toBe(0);
    expect(batches.t2.items.length).toBe(1);
    expect([...host.pendingFlushTypes]).toEqual(["t2"]);
    expect(host.pendingFlushRemoved.size).toBe(1);
    expect(host.pendingFlushRemoved.has(i2)).toBe(true);
    expect(host.pendingFlushRemoved.has(i1a)).toBe(false);
    expect(host.pendingFlushRemoved.has(i1b)).toBe(false);
  });
});

describe("R9-P6 C1-r3 K7Layer 收口（cap 降级 / rubble 配额 / desired 同步 / 多招牌异色）", () => {
  test("黄1 cap 命中且无 idle host：不计数 tierChange、显式降级并延后到下次 selection 变更重挂", () => {
    const cell = findBuildingCell();
    const extId = lodExtIdOf(cell.col, cell.row);
    const key = `b:${cell.col},${cell.row}`;
    const view: any = { tierOf: () => 0 };
    const selection: any = {
      selectionVersion: 1,
      added: [extId],
      addedCount: 1,
      removed: [],
      removedCount: 0,
      changedTier: [],
      changedTierCount: 0,
      focusX: 0,
      focusZ: 0,
    };
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const layer = makeStubLayer(new Array(32).fill(true));
      layer.applyLod(selection, { visibilityVersion: 0 }, view);
      expect(layer.tierChangeCount).toBe(0);
      expect(layer.hostCapDrops).toBe(1);
      expect(layer.mountCalls).toBe(0);
      expect(layer.hostByKey.has(key)).toBe(false);
      expect(layer.pendingSelOps.size).toBe(0);
      expect(layer.deferredHostCapKeys.get(key)).toBe(extId);
      expect(layer.desiredHostedKeys.has(key)).toBe(true);
      expect(layer.lastSelectionKeyMismatch).toBe(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      layer.mountExt = function (this: any, _extId: number, mountKey: string): "mounted" {
        this.hostByKey.set(mountKey, makeStubHost(true));
        this.activeKeySet.add(mountKey);
        this.mountCalls += 1;
        return "mounted";
      };
      layer.applyLod(
        { ...selection, selectionVersion: 2, added: [], addedCount: 0 },
        { visibilityVersion: 0 },
        view,
      );
      expect(layer.tierChangeCount).toBe(1);
      expect(layer.hostCapDrops).toBe(1);
      expect(layer.deferredHostCapKeys.size).toBe(0);
      expect(layer.pendingSelOps.size).toBe(0);
      expect(layer.hostByKey.has(key)).toBe(true);
      expect(layer.lastSelectionKeyMismatch).toBe(0);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }
  });

  test("黄2 distributeRubbleLimits 活跃 host 分摊且 idle host 配额为 0，Σ 上限 ≤ rubbleLimit", () => {
    const layer = makeStubLayer([true, true, false]);
    layer.rubbleLimit = 600;
    layer.distributeRubbleLimits();
    const limits = [...layer.hosts.values()].map((h: any) => h.limits[h.limits.length - 1]);
    expect(limits).toEqual([300, 300, 0]);
    expect(limits.reduce((a: number, b: number) => a + b, 0)).toBeLessThanOrEqual(600);

    layer.hosts.clear();
    for (let i = 0; i < 7; i += 1) layer.hosts.set(`a-${i}`, makeStubHost(true));
    layer.distributeRubbleLimits();
    const limits7 = [...layer.hosts.values()].map((h: any) => h.limits[h.limits.length - 1]);
    expect(limits7.reduce((a: number, b: number) => a + b, 0)).toBe(600);

    layer.hosts.clear();
    layer.hosts.set("idle-0", makeStubHost(false));
    layer.distributeRubbleLimits();
    expect([...layer.hosts.values()][0].limits.slice(-1)).toEqual([0]);
  });

  test("黄2 K7TileHost.setRubbleLimit 接受 0 配额（idle 生效）", () => {
    const proto = K7TileHost.prototype as unknown as {
      setRubbleLimit: (this: unknown, limit: number, intensity: number) => void;
    };
    const host: any = Object.create(K7TileHost.prototype);
    Object.assign(host, {
      rubbleLimit: 600,
      rubbleIntensity: 0.5,
      fx: { rubble: { liveLimit: 600, intensity: 0.5 } },
    });
    proto.setRubbleLimit.call(host, 0, 0.75);
    expect(host.rubbleLimit).toBe(0);
    expect(host.fx.rubble.liveLimit).toBe(0);
    expect(host.fx.rubble.intensity).toBe(0.75);
    proto.setRubbleLimit.call(host, 120, 0.5);
    expect(host.rubbleLimit).toBe(120);
    expect(host.fx.rubble.liveLimit).toBe(120);
  });

  test("绿5 多招牌异色：recomputeSignStats/exitBlock 与旧 signStats 首个非 dead sign trim 色一致", () => {
    const proto = K7TileHost.prototype as unknown as {
      updateSignStatsFor: (this: unknown, keys: Iterable<string>) => void;
      exitBlock: (this: unknown, key: string, defer?: boolean) => void;
    };
    const partDead: any = {
      kind: "sign",
      dead: true,
      id: 0,
      items: [{ b: { type: "trim" }, c: { getHex: () => 0x999999 } }],
    };
    const partA: any = {
      kind: "sign",
      dead: false,
      id: 1,
      items: [
        { b: { type: "wall" }, c: { getHex: () => 0xffffff } },
        { b: { type: "trim" }, c: { getHex: () => 0x112233 } },
      ],
    };
    const partB: any = {
      kind: "sign",
      dead: false,
      id: 2,
      items: [{ b: { type: "trim" }, c: { getHex: () => 0x445566 } }],
    };
    const blockA: any = { parts: [partA], failed: 0, __k7SignCount: 1 };
    const blockB: any = { parts: [partB], failed: 0, __k7SignCount: 1 };
    partA.b = blockA;
    partB.b = blockB;
    const keyA = "b:1,1";
    const keyB = "b:2,2";
    const city: any = { parts: [partDead, partA, partB], batches: {}, pending: [], collapsed: 0 };
    const host: any = Object.create(K7TileHost.prototype);
    Object.assign(host, {
      activeKeys: new Set<string>(),
      blockByKey: new Map<string, any>(),
      specByKey: new Map<string, any>(),
      blockKeys: new Map<object, string>([
        [blockA, keyA],
        [blockB, keyB],
      ]),
      destroyedCells: new Set<string>(),
      ruinedKeys: new Set<string>(),
      progressSig: new Map<string, string>(),
      pendingRemovedBlocks: [] as unknown[],
      rubbleReplayKeys: new Set<string>(),
      pendingRubbleKeys: new Set<string>(),
      playedRubbleSig: new Set<string>(),
      fx: null,
      city,
      signPartTotal: 0,
      signColorHexValue: "none",
      signColorKey: null as string | null,
    });
    host.activeKeys.add(keyA);
    host.activeKeys.add(keyB);
    host.blockByKey.set(keyA, blockA);
    host.blockByKey.set(keyB, blockB);
    proto.updateSignStatsFor.call(host, [keyA, keyB]);
    expect(host.signColorHexValue).toBe("0x112233");
    expect(host.signColorKey).toBe(keyA);
    expect(host.signColorHexValue).toBe(signStats(city.parts).signColorHex);
    proto.exitBlock.call(host, keyA, true);
    expect(host.signColorHexValue).toBe("0x445566");
    expect(host.signColorKey).toBe(keyB);
    expect(host.signColorHexValue).toBe(signStats(city.parts).signColorHex);
    expect(host.blockKeys.has(blockA)).toBe(false);
  });
});

describe("R9-P6 C1-fix 阻塞1 K7TileHost finishBatch 续跑 pending flush", () => {
  test("exitBlock(defer=true) >4 types：finishBatch 后 pendingFlushTypes>0 且 hasPendingDirty()===true，循环 flush 完才清", () => {
    const proto = K7TileHost.prototype as unknown as {
      exitBlock: (this: unknown, key: string, defer: boolean) => void;
      finishBatch: (this: unknown, limit: number, packTimeMs: number) => number;
      hasPendingDirty: (this: unknown) => boolean;
      flushRemovedBlocks: (this: unknown, limit: number) => void;
      purgePendingForBlock: (this: unknown, block: unknown) => void;
      tombstoneBlockParts: (this: unknown, block: unknown) => void;
      hasPendingFlush: (this: unknown) => boolean;
      slotRevDirtyTypes: (this: unknown) => boolean;
    };
    const types = ["t0", "t1", "t2", "t3", "t4", "t5"];
    const batches: Record<string, any> = {};
    const removedBatchItems: Record<string, any[]> = {};
    for (const type of types) {
      const item: any = { type, b: null, i: 0 };
      batches[type] = { type, items: [item] };
      removedBatchItems[type] = [item];
    }
    const block: any = { __k7LodId: 7, __k7BatchItems: removedBatchItems, parts: [], __k7SignCount: 0 };
    const host: any = {
      city: { batches, parts: [], pending: [] },
      specByKey: new Map(),
      blockByKey: new Map([["k", block]]),
      activeKeys: new Set(["k"]),
      blockKeys: new Set([block]),
      ruinedKeys: new Set<string>(),
      progressSig: new Map<string, string>(),
      pendingRemovedBlocks: [],
      pendingFlushRemoved: new Set<any>(),
      pendingFlushTypes: new Set<string>(),
      rubbleReplayKeys: new Set<string>(),
      pendingRubbleKeys: new Set<string>(),
      playedRubbleSig: new Map<string, string>(),
      signPartTotal: 0,
      signColorKey: null,
      signColorHexValue: "none",
      dirtyAll: false,
      dirtyBatchTypes: new Set<string>(),
      dirtyBatchOrder: [] as string[],
      dirtyBlockKeys: new Set<string>(),
      fullDirtyTypes: new Set<string>(),
      slotRevApplied: new Map<string, number>(),
      needsRefresh: false,
      packTimeCap: false,
      removeItemVisits: 0,
      compactPartsVisits: 0,
      tombstoneCount: 0,
      fx: null,
      exitBlockRefreshCalls: 0,
      removeRubbleForKey: () => undefined,
      enqueueSlotRevDirty: () => false,
      recomputeTotal: () => undefined,
      ensureFx: () => undefined,
      flushRubble: () => undefined,
      refreshMeshes: function (limit: number) {
        this.flushRemovedBlocks(limit < 0 ? -1 : Math.min(limit, 4));
        this.dirtyBatchTypes.clear();
        this.dirtyBatchOrder.length = 0;
        this.dirtyBlockKeys.clear();
        this.dirtyAll = false;
        for (const type of Object.keys(this.city.batches)) {
          const b = this.city.batches[type];
          this.slotRevApplied.set(type, (b.__slotRev ?? 0) >>> 0);
        }
        return 0;
      },
    };
    host.flushRemovedBlocks = function (limit: number) {
      proto.flushRemovedBlocks.call(this, limit);
    };
    host.purgePendingForBlock = function (block: unknown) {
      proto.purgePendingForBlock.call(this, block);
    };
    host.tombstoneBlockParts = function (block: unknown) {
      proto.tombstoneBlockParts.call(this, block);
    };
    host.hasPendingFlush = function () {
      return proto.hasPendingFlush.call(this);
    };
    host.hasPendingDirty = function () {
      return proto.hasPendingDirty.call(this);
    };
    host.slotRevDirtyTypes = () => false;
    proto.exitBlock.call(host, "k", true);
    expect(host.exitBlockRefreshCalls).toBe(1);
    proto.finishBatch.call(host, 64, 8);
    expect(host.pendingFlushTypes.size).toBeGreaterThan(0);
    expect(proto.hasPendingDirty.call(host)).toBe(true);
    let guard = 0;
    while ((host.pendingFlushTypes.size > 0 || proto.hasPendingDirty.call(host)) && guard < 8) {
      proto.finishBatch.call(host, 64, 8);
      guard += 1;
    }
    expect(host.pendingFlushTypes.size).toBe(0);
    expect(proto.hasPendingDirty.call(host)).toBe(false);
    expect(Number.isFinite(host.removeItemVisits)).toBe(true);
    expect(host.removeItemVisits).toBeGreaterThan(0);
    for (const type of types) {
      for (const item of removedBatchItems[type]) {
        expect(batches[type].items).not.toContain(item);
      }
    }
    expect(host.pendingRemovedBlocks.length).toBe(0);
    expect(host.pendingFlushRemoved.size).toBe(0);
  });
});

describe("R9-P6 C1-r3 finishBatch hasPendingFlush 独立续跑 + limit=0 不 dirtyAll", () => {
  function makeHostWithRemovedTypes(typeCount: number): any {
    const proto = K7TileHost.prototype as any;
    const types: string[] = [];
    const batches: Record<string, any> = {};
    const removedBatchItems: Record<string, any[]> = {};
    for (let i = 0; i < typeCount; i += 1) {
      const type = `t${i}`;
      types.push(type);
      const item: any = { type, b: null, i: 0 };
      batches[type] = { type, local: false, items: [item] };
      removedBatchItems[type] = [item];
    }
    const block: any = { __k7LodId: 7, __k7BatchItems: removedBatchItems, parts: [], __k7SignCount: 0 };
    const host: any = {
      city: { batches, parts: [], pending: [] },
      group: {},
      specByKey: new Map(),
      blockByKey: new Map([["k", block]]),
      activeKeys: new Set(["k"]),
      blockKeys: new Set([block]),
      ruinedKeys: new Set<string>(),
      progressSig: new Map<string, string>(),
      pendingRemovedBlocks: [],
      pendingFlushRemoved: new Set<any>(),
      pendingFlushTypes: new Set<string>(),
      rubbleReplayKeys: new Set<string>(),
      pendingRubbleKeys: new Set<string>(),
      playedRubbleSig: new Map<string, string>(),
      signPartTotal: 0,
      signColorKey: null,
      signColorHexValue: "none",
      dirtyAll: false,
      dirtyBatchTypes: new Set<string>(),
      dirtyBatchOrder: [] as string[],
      dirtyBlockKeys: new Set<string>(),
      fullDirtyTypes: new Set<string>(),
      slotRevApplied: new Map<string, number>(),
      needsRefresh: false,
      packTimeCap: false,
      removeItemVisits: 0,
      compactPartsVisits: 0,
      tombstoneCount: 0,
      fx: null,
      exitBlockRefreshCalls: 0,
      batchMeshes: new Map<string, any>(),
      ownedGeometries: new Set<unknown>(),
      lodBlocks: [],
      lodView: null,
      meshes: [],
      hostRepacks: 0,
      hostUploads: 0,
      hostUploadSlots: 0,
      hostUploadRanges: 0,
      packItemVisits: 0,
      hiddenRedirectVisits: 0,
      lowDropped: 0,
      lowLeaks: 0,
      batchPackCalls: 0,
      dirtyBatchPacks: 0,
      skippedBatches: 0,
      deferredBatchPacks: 0,
      dirtyBlocks: 0,
      packedItems: 0,
      fullItemsCount: 0,
      summaryTriangles: 0,
      summaryInstances: 0,
      liveBatchCount: 0,
      packedByTierTotal: [] as number[],
      trisByTierTotal: [] as number[],
      visibleBlocksByTier: [] as number[],
      refreshMeshesCalls: 0,
      removeRubbleForKey: () => undefined,
      enqueueSlotRevDirty: () => false,
      slotRevDirtyTypes: () => false,
      recomputeTotal: () => undefined,
      ensureFx: () => undefined,
      flushRubble: () => undefined,
      hasPendingFlush: function () {
        return proto.hasPendingFlush.call(this);
      },
      hasPendingDirty: function () {
        return proto.hasPendingDirty.call(this);
      },
      flushRemovedBlocks: function (limit: number) {
        proto.flushRemovedBlocks.call(this, limit);
      },
      purgePendingForBlock: function (b: unknown) {
        proto.purgePendingForBlock.call(this, b);
      },
      tombstoneBlockParts: function (b: unknown) {
        proto.tombstoneBlockParts.call(this, b);
      },
    };
    host.refreshMeshes = function (limit: number) {
      this.refreshMeshesCalls += 1;
      this.flushRemovedBlocks(limit < 0 ? -1 : Math.min(limit, 4));
      this.dirtyBatchTypes.clear();
      this.dirtyBatchOrder.length = 0;
      this.dirtyBlockKeys.clear();
      this.dirtyAll = false;
      for (const type of Object.keys(this.city.batches)) {
        const b = this.city.batches[type];
        this.slotRevApplied.set(type, (b.__slotRev ?? 0) >>> 0);
      }
      return 0;
    };
    proto.exitBlock.call(host, "k", true);
    return host;
  }

  test("needsRefresh=false 且仅 pendingFlush：finishBatch 仍续跑 refreshMeshes（独立钉住 pending 含 hasPendingFlush）", () => {
    const proto = K7TileHost.prototype as any;
    const host = makeHostWithRemovedTypes(6);
    host.needsRefresh = false;
    expect(host.refreshMeshesCalls).toBe(0);
    proto.finishBatch.call(host, 64, 8);
    expect(host.refreshMeshesCalls).toBe(1);
    expect(host.pendingFlushTypes.size).toBe(2);
    expect(proto.hasPendingDirty.call(host)).toBe(true);
    let guard = 0;
    while (proto.hasPendingFlush.call(host) && guard < 8) {
      proto.finishBatch.call(host, 64, 8);
      guard += 1;
    }
    expect(host.refreshMeshesCalls).toBe(2);
    expect(host.pendingFlushTypes.size).toBe(0);
    expect(proto.hasPendingDirty.call(host)).toBe(false);
  });

  test("limit=0 + 仅 pendingFlush：refreshMeshes 不置 dirtyAll、不产生整 host 重打包/deferred", () => {
    const proto = K7TileHost.prototype as any;
    const host = makeHostWithRemovedTypes(2);
    host.needsRefresh = false;
    // 仅保留 pending flush：清掉 exitBlock 的其它状态，pendingFlushTypes/pendingRemovedBlocks/pendingFlushRemoved 保持
    host.dirtyBatchTypes.clear();
    host.dirtyBatchOrder.length = 0;
    host.dirtyBlockKeys.clear();
    host.dirtyAll = false;
    expect(host.pendingFlushTypes.size).toBe(2);
    expect(proto.hasPendingFlush.call(host)).toBe(true);
    const packed = proto.refreshMeshes.call(host, 0, 8);
    expect(packed).toBe(0);
    expect(host.dirtyAll).toBe(false);
    expect(host.dirtyBatchTypes.size).toBe(0);
    expect(host.deferredBatchPacks).toBe(0);
    expect(host.dirtyBatchPacks).toBe(0);
    expect(host.pendingFlushTypes.size).toBe(2);
  });
});

describe("B2 全局 pristine block LRU（A：跨 host 命中/specSig/回退/rebind/生命周期）", () => {
  const spec: any = {
    localO: 1,
    localS: 2,
    localX: 3,
    localZ: 4,
    floors: 2,
    kind: "k",
    district: "bay",
    retail: false,
    traditional: false,
    style: "s",
    variant: "v",
    design: "d",
    partitions: 1,
    furniture: 1,
    big: false,
    channel: "",
    back: false,
    brand: "",
    address: "",
  };

  function makeCacheHost(): any {
    const host: any = Object.create(K7TileHost.prototype);
    Object.assign(host, {
      destroyedCells: new Set<string>(),
      ruinedKeys: new Set<string>(),
      ledger: null,
      seed: LAYOUT_SEED,
      registerBlock: () => undefined,
      markBlockBatchDirty: () => undefined,
    });
    return host;
  }

  beforeEach(() => {
    clearGlobalK7BlockCache();
  });
  afterEach(() => {
    clearGlobalK7BlockCache();
  });

  test("跨 host cacheBlock→cacheTake 命中且单次消费；specSig 不匹配不命中；损坏/ruined/collapsed 不进 cache", () => {
    const proto = K7TileHost.prototype as unknown as {
      cacheBlock: (this: unknown, key: string, block: unknown, spec: unknown) => void;
      cacheTake: (this: unknown, key: string, spec: unknown) => any;
      isCacheableBlock: (this: unknown, block: unknown, key: string) => boolean;
    };
    const hostA = makeCacheHost();
    const hostB = makeCacheHost();
    const key = "b:5,6";
    const block: any = { failed: Number.POSITIVE_INFINITY, parts: [] };
    expect(proto.isCacheableBlock.call(hostA, block, key)).toBe(true);
    proto.cacheBlock.call(hostA, key, block, spec);
    expect(globalBlockCacheSize()).toBe(1);
    const taken = proto.cacheTake.call(hostB, key, spec);
    expect(taken).not.toBeNull();
    expect(taken.block).toBe(block);
    expect(globalBlockCacheSize()).toBe(0);
    expect(proto.cacheTake.call(hostB, key, spec)).toBeNull();

    proto.cacheBlock.call(hostA, key, block, spec);
    expect(proto.cacheTake.call(hostB, key, { ...spec, floors: 3 })).toBeNull();

    const damaged: any = { failed: Number.POSITIVE_INFINITY, parts: [{ dead: true, f: 0 }] };
    expect(proto.isCacheableBlock.call(hostA, damaged, key)).toBe(false);
    const notPristine: any = { failed: 1, parts: [] };
    expect(proto.isCacheableBlock.call(hostA, notPristine, key)).toBe(false);
    hostA.ruinedKeys.add("b:9,9");
    expect(proto.isCacheableBlock.call(hostA, block, "b:9,9")).toBe(false);
    hostA.destroyedCells.add("b:8,8");
    expect(proto.isCacheableBlock.call(hostA, block, "b:8,8")).toBe(false);
    const ledgerBlock: any = { failed: Number.POSITIVE_INFINITY, parts: [] };
    hostA.ledger = { entries: new Map([["b:7,7", { deadParts: ["p1"] }]]) };
    expect(proto.isCacheableBlock.call(hostA, ledgerBlock, "b:7,7")).toBe(false);
    hostA.ledger = { entries: new Map([["b:6,6", { collapsed: true }]]) };
    expect(proto.isCacheableBlock.call(hostA, ledgerBlock, "b:6,6")).toBe(false);
  });

  test("全局 LRU cap 淘汰最旧项且硬上限不变", () => {
    const proto = K7TileHost.prototype as unknown as {
      cacheBlock: (this: unknown, key: string, block: unknown, spec: unknown) => void;
      cacheTake: (this: unknown, key: string, spec: unknown) => any;
    };
    const prevCap = getK7BlockCacheCap();
    try {
      setK7BlockCacheCapForTest(2);
      const host = makeCacheHost();
      for (const k of ["b:1,1", "b:2,2", "b:3,3"]) {
        proto.cacheBlock.call(host, k, { failed: Number.POSITIVE_INFINITY, parts: [], tag: k }, spec);
      }
      expect(globalBlockCacheSize()).toBe(2);
      expect(globalBlockCacheEvictions()).toBe(1);
      expect(proto.cacheTake.call(host, "b:1,1", spec)).toBeNull();
      expect(proto.cacheTake.call(host, "b:2,2", spec)?.block?.tag).toBe("b:2,2");
      expect(proto.cacheTake.call(host, "b:3,3", spec)?.block?.tag).toBe("b:3,3");
      expect(globalBlockCacheEvictions()).toBe(1);
    } finally {
      setK7BlockCacheCapForTest(prevCap);
    }
  });

  test("跨 host restoreCachedBlock：batch.items 无重复、item.b/i 重绑新 host、slotRev 递增、register/markDirty", () => {
    const proto = K7TileHost.prototype as unknown as {
      cacheBlock: (this: unknown, key: string, block: unknown, spec: unknown) => void;
      cacheTake: (this: unknown, key: string, spec: unknown) => any;
      restoreCachedBlock: (this: unknown, cached: unknown, key: string, spec: unknown) => void;
    };
    const hostA = makeCacheHost();
    const hostB = makeCacheHost();
    const item: any = { b: null, i: 0 };
    const part: any = { id: 99, items: [item] };
    const block: any = { failed: Number.POSITIVE_INFINITY, parts: [part], __k7BatchItems: { trim: [item] } };
    const key = "b:4,4";
    proto.cacheBlock.call(hostA, key, block, spec);
    const cached = proto.cacheTake.call(hostB, key, spec);
    const oldBatch: any = { type: "trim", items: [] };
    const newBatch: any = { type: "trim", local: false, items: [{ other: true }] };
    const registered: string[] = [];
    const marked: any[] = [];
    Object.assign(hostB, {
      city: { parts: [], batches: { trim: newBatch } },
      pendingRemovedBlocks: [],
      pendingFlushRemoved: new Set<any>([item]),
      pendingFlushTypes: new Set<string>(["trim"]),
      blockKeys: new Map<object, string>(),
      blockByKey: new Map<string, any>(),
      specByKey: new Map<string, any>(),
      activeKeys: new Set<string>(),
      registerBlock: (k: string) => registered.push(k),
      markBlockBatchDirty: (b: any) => marked.push(b),
      // restoreCachedBlock 使用块上的原始 batch 引用做去重；这里让 item.b 指向旧 host batch
    });
    item.b = oldBatch;
    proto.restoreCachedBlock.call(hostB, cached, key, spec);
    expect(newBatch.items.filter((it: any) => it === item).length).toBe(1);
    expect(newBatch.items.length).toBe(2);
    expect(item.b).toBe(newBatch);
    expect(item.i).toBe(1);
    expect(part.id).toBe(0);
    expect(item.__k7PartIndex).toBe(0);
    expect(newBatch.__slotRev).toBe(1);
    expect(registered).toEqual([key]);
    expect(marked.length).toBe(1);
    expect(hostB.pendingFlushRemoved.has(item)).toBe(false);
  });

  test("全局 cache key 含 seed/district：不同 seed 同 blockKey/spec 不互相命中", () => {
    const proto = K7TileHost.prototype as unknown as {
      cacheBlock: (this: unknown, key: string, block: unknown, spec: unknown) => void;
      cacheTake: (this: unknown, key: string, spec: unknown) => any;
    };
    const hostA = makeCacheHost();
    const hostB = makeCacheHost();
    hostB.seed = LAYOUT_SEED + 1;
    const key = "b:12,12";
    const block: any = { failed: Number.POSITIVE_INFINITY, parts: [] };
    proto.cacheBlock.call(hostA, key, block, spec);
    expect(proto.cacheTake.call(hostB, key, spec)).toBeNull();
    expect(proto.cacheTake.call(hostA, key, spec)?.block).toBe(block);
    proto.cacheBlock.call(hostA, key, block, spec);
    expect(proto.cacheTake.call(hostA, key, { ...spec, district: "other" })).toBeNull();
  });

  test("host dispose 不清全局 cache；全局 cache 有界；reset 由 K7Layer 清理", () => {
    const proto = K7TileHost.prototype as unknown as {
      cacheBlock: (this: unknown, key: string, block: unknown, spec: unknown) => void;
      dispose: (this: unknown) => void;
    };
    const hostA = makeCacheHost();
    const key = "b:11,11";
    const block: any = { failed: Number.POSITIVE_INFINITY, parts: [] };
    proto.cacheBlock.call(hostA, key, block, spec);
    expect(globalBlockCacheSize()).toBe(1);
    const disposable: any = Object.create(K7TileHost.prototype);
    Object.assign(disposable, {
      fxHost: null,
      fx: null,
      sharedAssets: null,
      city: null,
      genTextures: null,
      meshes: [],
      batchMeshes: new Map(),
      slotRevApplied: new Map(),
      ownedGeometries: new Set(),
      group: null,
      lodView: null,
      lodBlocks: [],
      activeKeys: new Set<string>(),
      destroyedCells: new Set<string>(),
      blockByKey: new Map(),
      specByKey: new Map(),
      blockKeys: new Map(),
      ruinedKeys: new Set<string>(),
      liveBatchCount: 0,
      dirtyBatchOrder: [],
      dirtyBatchTypes: new Set<string>(),
      fullDirtyTypes: new Set<string>(),
      lodBlocksDirty: false,
      progressSig: new Map(),
      rubbleReplayKeys: new Set<string>(),
      pendingRubbleKeys: new Set<string>(),
      playedRubbleSig: new Map(),
      pendingRemovedBlocks: [],
      pendingFlushRemoved: new Set<any>(),
      pendingFlushTypes: new Set<string>(),
      tombstoneCount: 0,
      ledgerDirtyKeys: new Set<string>(),
      ledgerDirtyAll: false,
      signPartTotal: 0,
      signColorHexValue: "none",
      signColorKey: null,
      packTimeCap: false,
      idleFrames: 0,
    });
    proto.dispose.call(disposable);
    expect(globalBlockCacheSize()).toBe(1);
  });

  test("旧 host dispose 断开 batch/items 引用（cache 滞留引用解除）", () => {
    const proto = K7TileHost.prototype as unknown as { dispose: (this: unknown) => void };
    const item: any = { b: null, i: 0 };
    const batch: any = { type: "trim", items: [item], __visibleItems: [item], mesh: { geometry: null } };
    item.b = batch;
    const disposable: any = Object.create(K7TileHost.prototype);
    Object.assign(disposable, {
      fxHost: null,
      fx: null,
      sharedAssets: null,
      city: { batches: { trim: batch }, mats: {}, parts: [] },
      genTextures: null,
      meshes: [],
      batchMeshes: new Map(),
      slotRevApplied: new Map(),
      ownedGeometries: new Set(),
      group: null,
      lodView: null,
      lodBlocks: [],
      activeKeys: new Set<string>(),
      destroyedCells: new Set<string>(),
      blockByKey: new Map(),
      specByKey: new Map(),
      blockKeys: new Map(),
      ruinedKeys: new Set<string>(),
      liveBatchCount: 0,
      dirtyBatchOrder: [],
      dirtyBatchTypes: new Set<string>(),
      fullDirtyTypes: new Set<string>(),
      lodBlocksDirty: false,
      progressSig: new Map(),
      rubbleReplayKeys: new Set<string>(),
      pendingRubbleKeys: new Set<string>(),
      playedRubbleSig: new Map(),
      pendingRemovedBlocks: [],
      pendingFlushRemoved: new Set<any>(),
      pendingFlushTypes: new Set<string>(),
      tombstoneCount: 0,
      ledgerDirtyKeys: new Set<string>(),
      ledgerDirtyAll: false,
      signPartTotal: 0,
      signColorHexValue: "none",
      signColorKey: null,
      packTimeCap: false,
      idleFrames: 0,
    });
    proto.dispose.call(disposable);
    expect(item.b).toBeNull();
    expect(batch.items.length).toBe(0);
    expect(batch.__visibleItems).toBeNull();
  });
});

describe("C1-fix PB1/PB2：落地代次 / worst 不重置 / type 级增量判定", () => {
  function makeLandingLayer(host: any, entry: any) {
    const layer: any = Object.create(K7Layer.prototype);
    Object.assign(layer, {
      hosts: new Map([["1,2", host]]),
      hostByKey: new Map([["b:1,1", host]]),
      pendingLanding: new Map([["b:1,1", entry]]),
      pendingSelOps: new Map(),
      frameSeq: entry.queuedFrame,
      tierLandedCount: 0,
      episodeLandedCount: 0,
      maxTierLandingFrames: 0,
      maxRepackLandingFrames: 0,
      maxMountLandingFrames: 0,
      lastSettledMaxTierLandingFrames: 0,
      lastSettledMaxRepackLandingFrames: 0,
      lastSettledMaxMountLandingFrames: 0,
      worstSettledMaxTierLandingFrames: 0,
      worstSettledMaxRepackLandingFrames: 0,
      worstSettledMaxMountLandingFrames: 0,
      maxRepackQueueFrames: 0,
      maxRepackPackFrames: 0,
      maxRepackIncrementalLandingFrames: 0,
      maxRepackFullLandingFrames: 0,
      repackIncrementalLandedCount: 0,
      repackFullLandedCount: 0,
    });
    return layer;
  }

  test("PB1 finger：packed=-1 且 registeredSeq 后未重 pack 的 culled→visible repackOnly 不得记 0 帧落地", () => {
    const host: any = {
      tx: 1,
      tz: 2,
      hasPendingDirty: () => false,
      packedTierOf: () => -1,
      packedSeqOf: () => 5,
    };
    const entry = {
      key: "b:1,1",
      extId: 1,
      host,
      targetTier: 2,
      queuedFrame: 10,
      repackOnly: true,
      registeredSeq: 5,
    };
    const layer = makeLandingLayer(host, entry);
    layer.resolveLandings();
    expect(layer.pendingLanding.has("b:1,1")).toBe(true);
    expect(layer.tierLandedCount).toBe(0);
    expect(layer.maxRepackLandingFrames).toBe(0);
  });

  test("PB1：registeredSeq 后 pack 过（seq 增）且 packed=-1 / packed=target 才落地", () => {
    const hostCulled: any = {
      tx: 1,
      tz: 2,
      hasPendingDirty: () => false,
      packedTierOf: () => -1,
      packedSeqOf: () => 6,
      lastPackIncrementalOf: () => true,
    };
    const entryCulled = {
      key: "b:1,1",
      extId: 1,
      host: hostCulled,
      targetTier: 2,
      queuedFrame: 12,
      repackOnly: true,
      registeredSeq: 5,
    };
    const layerCulled = makeLandingLayer(hostCulled, entryCulled);
    layerCulled.frameSeq = 14;
    layerCulled.resolveLandings();
    expect(layerCulled.pendingLanding.size).toBe(0);
    expect(layerCulled.tierLandedCount).toBe(1);
    expect(layerCulled.maxRepackLandingFrames).toBe(2);

    const hostTier: any = {
      tx: 1,
      tz: 2,
      hasPendingDirty: () => false,
      packedTierOf: () => 2,
      packedSeqOf: () => 7,
      lastPackIncrementalOf: () => true,
    };
    const entryTier = {
      key: "b:1,1",
      extId: 1,
      host: hostTier,
      targetTier: 2,
      queuedFrame: 20,
      repackOnly: true,
      registeredSeq: 6,
    };
    const layerTier = makeLandingLayer(hostTier, entryTier);
    layerTier.frameSeq = 21;
    layerTier.resolveLandings();
    expect(layerTier.pendingLanding.size).toBe(0);
    expect(layerTier.tierLandedCount).toBe(1);
    expect(layerTier.maxRepackLandingFrames).toBe(1);
  });

  test("PB1 worst 计数跨 episode 不重置（晚段 0 帧不掩盖早段 >2）", () => {
    const host: any = { tx: 1, tz: 2, hasPendingDirty: () => false };
    const layer = makeLandingLayer(host, {
      key: "b:1,1",
      extId: 1,
      host,
      targetTier: 0,
      queuedFrame: 0,
      repackOnly: true,
      registeredSeq: 0,
    });
    layer.pendingLanding.clear();
    layer.maxRepackLandingFrames = 5;
    layer.episodeLandedCount = 1;
    layer.settleLandingEpisode();
    expect(layer.lastSettledMaxRepackLandingFrames).toBe(5);
    expect(layer.worstSettledMaxRepackLandingFrames).toBe(5);
    expect(layer.maxRepackLandingFrames).toBe(0);
    layer.maxRepackLandingFrames = 0;
    layer.episodeLandedCount = 1;
    layer.settleLandingEpisode();
    expect(layer.lastSettledMaxRepackLandingFrames).toBe(0);
    expect(layer.worstSettledMaxRepackLandingFrames).toBe(5);
  });

  test("PB2 type 级判定：同 host 混有 full 脏类型时增量类型仍判可增量；atlas/结构脏不算", () => {
    const proto = K7TileHost.prototype as unknown as { hasIncrementalDirty: (this: unknown) => boolean };
    const eligibleBatch: any = {
      __key: "trim",
      __packRev: 0,
      __synced: 0,
      items: [],
      __visibleItems: [],
      __lodBlockState: {},
      __packedByTier: [],
      __trisByTier: [],
      __lodLowDroppedByBlock: {},
    };
    const host: any = Object.create(K7TileHost.prototype);
    const keyBlock: any = { __k7BatchItems: { trim: [{}] } };
    Object.assign(host, {
      dirtyAll: false,
      dirtyBlockKeys: new Set<string>(),
      blockByKey: new Map<string, any>([["b:1,1", keyBlock]]),
      dirtyBatchTypes: new Set<string>(["wall", "trim"]),
      fullDirtyTypes: new Set<string>(["wall"]),
      pendingFlushTypes: new Set<string>(),
      city: { batches: { wall: { __key: "wall", items: [] }, trim: eligibleBatch } },
    });
    expect(proto.hasIncrementalDirty.call(host)).toBe(true);

    host.dirtyBatchTypes = new Set<string>(["wall"]);
    expect(proto.hasIncrementalDirty.call(host)).toBe(false);

    host.dirtyBlockKeys = new Set<string>(["b:1,1"]);
    expect(proto.hasIncrementalDirty.call(host)).toBe(true);
    host.dirtyBlockKeys = new Set<string>(["b:missing"]);
    expect(proto.hasIncrementalDirty.call(host)).toBe(false);
    host.dirtyBlockKeys = new Set<string>();

    host.dirtyBatchTypes = new Set<string>(["jpLogo"]);
    host.city.batches.jpLogo = eligibleBatch;
    expect(proto.hasIncrementalDirty.call(host)).toBe(false);

    host.dirtyBatchTypes = new Set<string>(["trim"]);
    host.fullDirtyTypes = new Set<string>(["trim"]);
    expect(proto.hasIncrementalDirty.call(host)).toBe(false);

    host.fullDirtyTypes = new Set<string>();
    eligibleBatch.__synced = 1;
    expect(proto.hasIncrementalDirty.call(host)).toBe(false);

    host.dirtyAll = true;
    expect(proto.hasIncrementalDirty.call(host)).toBe(false);
  });
});

describe("B2 deadSig 回填：原地消隐后签名同步、下次 tier 变化走增量且与 full 等价", () => {
  function lodViewOf(
    blocks: any[],
    tiers: Map<number, { tier: number; visible: boolean }>,
    incremental: boolean,
  ) {
    return {
      blocks,
      incremental,
      tierOf: (id: number) => tiers.get(id)?.tier ?? 10,
      visibleOf: (id: number) => tiers.get(id)?.visible === true,
    };
  }

  function buildHostFixture() {
    const batch: any = { type: "wall", items: [] };
    const mkBlock = (id: number, lvls: number[], failed: number) => {
      const items = lvls.map((lvl, idx) => {
        const it: any = {
          i: batch.items.length,
          m: new THREE.Matrix4().makeTranslation(id * 100 + idx, 1, 0),
          c: new THREE.Color(0xffffff),
          __k7Block: `b:${id},0`,
          __k7LodLevel: lvl,
          __k7LodId: id,
          b: batch,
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
      const parts = items.map((it: any, idx: number) => ({ id: id * 10 + idx, dead: false, b: null as any, items: [it] }));
      const block: any = {
        __k7Key: `b:${id},0`,
        __k7LodId: id,
        __k7BatchItems: { wall: items },
        __k7BatchLodItems: { wall: levels },
        __k7BatchLodDropped: { wall: dropped },
        __k7DeadGen: 0,
        failed,
        parts,
      };
      for (const p of parts) p.b = block;
      return block;
    };
    const block1 = mkBlock(1, [2, 1], 0);
    const block2 = mkBlock(2, [2, 0], Number.POSITIVE_INFINITY);
    const city: any = {
      batches: { wall: batch },
      mats: { wall: new THREE.MeshBasicMaterial() },
      parts: [...block1.parts, ...block2.parts],
      pending: [],
      __k7DeadVer: 0,
    };
    const host: any = Object.create(K7TileHost.prototype);
    const dirtyCalls: Array<{ block: any; types?: string[] }> = [];
    const proto = K7TileHost.prototype as any;
    Object.assign(host, {
      city,
      blockByKey: new Map<string, any>([
        ["b:1,0", block1],
        ["b:2,0", block2],
      ]),
      ruinedKeys: new Set<string>(),
      destroyedCells: new Set<string>(),
      ledgerDirtyKeys: new Set<string>(),
      ledger: null,
      seed: 0,
      retireCalls: 0,
      retireFallbackRepacks: 0,
      retireInPlaceVisits: 0,
      hostUploads: 0,
      hostUploadSlots: 0,
      hostUploadRanges: 0,
      needsRefresh: false,
      fx: null,
      markBlockBatchDirty(block: any, types?: string[]) {
        dirtyCalls.push({ block, types: [...(types ?? [])] });
      },
      recomputeTotal() {},
      updateSignStatsFor() {},
      syncLedger() {},
      armRubbleReplay() {},
      removeRubbleForKey() {},
      purgePendingForBlock: function (b: any) {
        proto.purgePendingForBlock.call(this, b);
      },
    });
    return { batch, block1, block2, city, host, dirtyCalls };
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

  test("retireManyToRuin 原地消隐后回填 batch deadSig，下一次 tier 变化增量命中且与 fresh full 等价", () => {
    const fx = buildHostFixture();
    const proto = K7TileHost.prototype as any;
    const blocks = [fx.block1, fx.block2];
    const tiers = new Map<number, { tier: number; visible: boolean }>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 0, visible: true }],
    ]);
    const r0 = packBatchMesh(
      fx.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(fx.city, fx.city.pending),
      lodViewOf(blocks, tiers, false),
    )!;
    expect(r0.incremental).toBe(false);
    proto.retireManyToRuin.call(fx.host, ["b:1,0"]);
    expect(fx.dirtyCalls.length).toBe(0);
    expect(fx.block1.parts.every((p: any) => p.dead)).toBe(true);
    expect(fx.city.__k7DeadVer).toBe(1);
    const deadNow = collectDeadItems(fx.city, fx.city.pending);
    expect(deadNow?.size).toBe(2);
    expect(fx.batch.__lodDeadSig).toBe(computeBatchDeadSig(fx.batch, deadNow));
    expect(fx.batch.__lodDeadSig).not.toBe("");
    expect(fx.batch.__lodDeadVer).toBe(fx.city.__k7DeadVer);

    tiers.set(2, { tier: 1, visible: true });
    const r1 = packBatchMesh(
      fx.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(fx.city, fx.city.pending),
      lodViewOf(blocks, tiers, true),
    )!;
    expect(r1.incremental).toBe(true);

    const ref = buildHostFixture();
    for (const p of ref.block1.parts) p.dead = true;
    const refTiers = new Map<number, { tier: number; visible: boolean }>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 1, visible: true }],
    ]);
    const refRes = packBatchMesh(
      ref.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(ref.city, ref.city.pending),
      lodViewOf([ref.block1, ref.block2], refTiers, false),
    )!;
    expect(r1.packed).toBe(refRes.packed);
    expect(r1.hidden).toBe(refRes.hidden);
    expect(r1.packedByTier).toEqual(refRes.packedByTier);
    expect(r1.trisByTier).toEqual(refRes.trisByTier);
    expect(matrixSet(fx.batch, r1)).toEqual(matrixSet(ref.batch, refRes));
  });

  test("快路径校验 __lodDeadVer：retire 前同 batch 已有未 pack 的 staged dead 变化 → 重算签名且下次增量与 fresh full 等价", () => {
    const fx = buildHostFixture();
    const proto = K7TileHost.prototype as any;
    const blocks = [fx.block1, fx.block2];
    const tiers = new Map<number, { tier: number; visible: boolean }>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 0, visible: true }],
    ]);
    const r0 = packBatchMesh(
      fx.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(fx.city, fx.city.pending),
      lodViewOf(blocks, tiers, false),
    )!;
    expect(r0.incremental).toBe(false);
    expect(fx.batch.__lodDeadVer).toBe(0);
    // 模拟 staged breakPart：同 batch 的 block2 首个 part 已 dead 且按真实 markDeadDirty 登记 dirty 块
    const pStaged = fx.block2.parts[0];
    pStaged.dead = true;
    if (!(fx.batch.__lodDeadDirtyBlocks instanceof Set)) fx.batch.__lodDeadDirtyBlocks = new Set();
    fx.batch.__lodDeadDirtyBlocks.add(fx.block2);
    if (!(fx.batch.__lodDeadDirtyParts instanceof Map)) fx.batch.__lodDeadDirtyParts = new Map();
    fx.batch.__lodDeadDirtyParts.set(fx.block2, new Set([pStaged]));
    fx.city.__k7DeadDirtySeq = ((fx.city.__k7DeadDirtySeq ?? 0) + 1) >>> 0;
    fx.city.__k7DeadVer = 1;
    proto.retireManyToRuin.call(fx.host, ["b:1,0"]);
    const deadNow = collectDeadItems(fx.city, fx.city.pending);
    expect(fx.batch.__lodDeadSig).toBe(computeBatchDeadSig(fx.batch, deadNow));
    expect(fx.batch.__lodDeadVer).toBe(fx.city.__k7DeadVer);

    tiers.set(2, { tier: 1, visible: true });
    const r1 = packBatchMesh(
      fx.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(fx.city, fx.city.pending),
      lodViewOf(blocks, tiers, true),
    )!;
    expect(r1.incremental).toBe(true);

    const ref = buildHostFixture();
    for (const p of ref.block1.parts) p.dead = true;
    ref.block2.parts[0].dead = true;
    const refTiers = new Map<number, { tier: number; visible: boolean }>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 1, visible: true }],
    ]);
    const refRes = packBatchMesh(
      ref.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(ref.city, ref.city.pending),
      lodViewOf([ref.block1, ref.block2], refTiers, false),
    )!;
    expect(r1.packed).toBe(refRes.packed);
    expect(r1.hidden).toBe(refRes.hidden);
    expect(r1.packedByTier).toEqual(refRes.packedByTier);
    expect(r1.trisByTier).toEqual(refRes.trisByTier);
    expect(matrixSet(fx.batch, r1)).toEqual(matrixSet(ref.batch, refRes));
  });

  test("reconcileFromLedger 账本 collapsed 回填 batch deadSig 且下一次增量与 fresh full 等价", () => {
    const fx = buildHostFixture();
    const proto = K7TileHost.prototype as any;
    const cell = findBuildingCell();
    const key = `b:${cell.col},${cell.row}`;
    const ledger = createLedger();
    applyK7Progress(ledger, LAYOUT_SEED, key, {
      deadParts: [],
      failed: 0,
      lost: 0,
      hp: 0,
      collapsed: true,
      stage: "destroyed",
    });
    Object.assign(fx.host, {
      activeKeys: new Set<string>([key]),
      ledger,
      seed: LAYOUT_SEED,
      blockByKey: new Map<string, any>([[key, fx.block1]]),
      flushRubble() {},
    });
    fx.block1.__k7Key = key;
    const blocks = [fx.block1, fx.block2];
    const tiers = new Map<number, { tier: number; visible: boolean }>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 0, visible: true }],
    ]);
    packBatchMesh(
      fx.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(fx.city, fx.city.pending),
      lodViewOf(blocks, tiers, false),
    );
    const n = proto.reconcileFromLedger.call(fx.host);
    expect(n).toBe(1);
    const deadNow = collectDeadItems(fx.city, fx.city.pending);
    expect(deadNow?.size).toBe(2);
    expect(fx.batch.__lodDeadSig).toBe(computeBatchDeadSig(fx.batch, deadNow));
    expect(fx.batch.__lodDeadVer).toBe(fx.city.__k7DeadVer);

    tiers.set(2, { tier: 1, visible: true });
    const r1 = packBatchMesh(
      fx.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(fx.city, fx.city.pending),
      lodViewOf(blocks, tiers, true),
    )!;
    expect(r1.incremental).toBe(true);

    const ref = buildHostFixture();
    for (const p of ref.block1.parts) p.dead = true;
    const refTiers = new Map<number, { tier: number; visible: boolean }>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 1, visible: true }],
    ]);
    const refRes = packBatchMesh(
      ref.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(ref.city, ref.city.pending),
      lodViewOf([ref.block1, ref.block2], refTiers, false),
    )!;
    expect(r1.packed).toBe(refRes.packed);
    expect(r1.hidden).toBe(refRes.hidden);
    expect(r1.packedByTier).toEqual(refRes.packedByTier);
    expect(r1.trisByTier).toEqual(refRes.trisByTier);
    expect(matrixSet(fx.batch, r1)).toEqual(matrixSet(ref.batch, refRes));
  });

  test("C1-r2 漏签族：同 batch breakPart 推 seq + tombstone 未登记 bump → retire 后签名仍与 full 等价", () => {
    const fx = buildHostFixture();
    const proto = K7TileHost.prototype as any;
    fx.city.parts.forEach((p: any, i: number) => {
      p.id = i;
      for (const it of p.items ?? []) it.__k7PartIndex = i;
    });
    const blocks = [fx.block1, fx.block2];
    const tiers = new Map<number, { tier: number; visible: boolean }>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 0, visible: true }],
    ]);
    const r0 = packBatchMesh(
      fx.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(fx.city, fx.city.pending),
      lodViewOf(blocks, tiers, false),
    )!;
    expect(r0.incremental).toBe(false);
    expect(fx.batch.__lodDeadVer).toBe(0);

    const p2 = fx.block2.parts[0];
    p2.dead = true;
    fx.batch.__lodDeadDirtyBlocks = new Set([fx.block2]);
    fx.batch.__lodDeadDirtyParts = new Map([[fx.block2, new Set([p2])]]);
    fx.city.__k7DeadDirtySeq = ((fx.city.__k7DeadDirtySeq ?? 0) + 1) >>> 0;
    fx.city.__k7DeadVer = (fx.city.__k7DeadVer + 1) >>> 0;

    fx.host.tombstoneCount = 0;
    proto.tombstoneBlockParts.call(fx.host, fx.block2);
    expect(fx.city.parts[2].__releasedTombstone).toBe(true);

    proto.retireManyToRuin.call(fx.host, ["b:1,0"]);
    const deadNow = collectDeadItems(fx.city, fx.city.pending);
    expect(deadNow?.size).toBe(2);
    expect(fx.batch.__lodDeadSig).toBe(computeBatchDeadSig(fx.batch, deadNow));
    expect(fx.batch.__lodDeadVer).toBe(fx.city.__k7DeadVer);

    tiers.set(2, { tier: 1, visible: true });
    const r1 = packBatchMesh(
      fx.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(fx.city, fx.city.pending),
      lodViewOf(blocks, tiers, true),
    )!;
    expect(r1.incremental).toBe(true);

    const ref = buildHostFixture();
    for (const p of ref.block1.parts) p.dead = true;
    ref.city.parts = ref.city.parts.slice(0, 2);
    const refTiers = new Map<number, { tier: number; visible: boolean }>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 1, visible: true }],
    ]);
    const refRes = packBatchMesh(
      ref.city,
      { add() {} },
      "wall",
      new Set(),
      collectDeadItems(ref.city, ref.city.pending),
      lodViewOf([ref.block1, ref.block2], refTiers, false),
    )!;
    expect(r1.packed).toBe(refRes.packed);
    expect(r1.hidden).toBe(refRes.hidden);
    expect(r1.packedByTier).toEqual(refRes.packedByTier);
    expect(r1.trisByTier).toEqual(refRes.trisByTier);
    expect(matrixSet(fx.batch, r1)).toEqual(matrixSet(ref.batch, refRes));
  });

  test("fallback（unhandled）batch 不回填签名并保持 markBlockBatchDirty", () => {
    const fx = buildHostFixture();
    const proto = K7TileHost.prototype as any;
    const tiers = new Map<number, { tier: number; visible: boolean }>([
      [1, { tier: 0, visible: true }],
      [2, { tier: 0, visible: true }],
    ]);
    packBatchMesh(
      fx.city,
      { add() {} },
      "wall",
      new Set(),
      null,
      lodViewOf([fx.block1, fx.block2], tiers, false),
    );
    const baseSig = fx.batch.__lodDeadSig;
    for (const it of fx.block1.__k7BatchItems.wall) delete it.__k7Tier;
    proto.retireManyToRuin.call(fx.host, ["b:1,0"]);
    expect(fx.dirtyCalls.length).toBe(1);
    expect(fx.dirtyCalls[0].types).toContain("wall");
    expect(fx.batch.__lodDeadSig).toBe(baseSig);
    expect(fx.batch.__lodDeadVer).toBe(0);
  });
});
