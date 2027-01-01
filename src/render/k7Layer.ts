/** L3 K7 层（多 1024m tile host + LOD 4 档挂载/卸载 + 账本回放 + 当场塌落替换）。
 *  LOD 焦点由 selection diff 驱动 tier0|1 挂载、tier2|3|off 卸载；块级视锥剔除在 pack 阶段过滤可见；host 释放前先 syncLedger。 */
import * as THREE from "three";
import type { DemoLevel } from "../core/levels";
import { FULL_GRID_ORIGIN, LAYOUT_SEED, type District, type WindowBlock } from "../core/layout";
import { parseEntityKey } from "../core/worldData";
import { resolveEntityState, type DestroyLedger } from "../core/destroyLedger";
import { l3TileKeyOf, l3TileOfCell, windowBlockSpecAt } from "../core/l3Window";
import { LOD_SECTOR_METERS, lodColOfExtId, lodRowOfExtId, type LodSelectionOut } from "../core/lodPlan";
import type { LodResult } from "./lodEngine";
import { K7TileHost, clearGlobalK7BlockCache } from "./k7TileHost";
import { createGenSharedAssets, disposeGenSharedAssets, type GenSharedAssets } from "../core/genBlock";
import { K7_HOST_TIER_COUNT, K7_HOST_MAX_TIER, applyK7MaterialSideRules, type K7LodView } from "./k7Build";
import {
  DEFAULT_RUBBLE_INTENSITY,
  DEFAULT_RUBBLE_LIMIT,
  normalizeRubbleIntensity,
  normalizeRubbleLimit,
} from "../core/rubbleLimit";

export interface K7WindowStats {
  k7Blocks: number;
  k7BuildingBlocks: number;
  k7AliveBlocks: number;
  k7NonBuildingBlocks: number;
  partsTotal: number;
  partsDead: number;
  pending: number;
  collapsed: number;
  destroyedCells: number;
  failedBlocks: number;
  failedZeroBlocks: number;
  aliveLoadBearing: number;
  tierChangeCount: number;
  pendingSelOps: number;
  maxSelOpsPerFrame: number;
  repackBudgetOverruns: number;
  maxDirtyBatchPacksPerFrame: number;
  idleHosts: number;
  ledgerKeysVisited: number;
  selOpsApplied: number;
  selectionKeyMismatch: number;
  hostCapDrops: number;
  tierLandedCount: number;
  pendingLodPacks: number;
  maxTierLandingFrames: number;
  maxRepackLandingFrames: number;
  maxMountLandingFrames: number;
  lastSettledMaxTierLandingFrames: number;
  lastSettledMaxRepackLandingFrames: number;
  lastSettledMaxMountLandingFrames: number;
  worstSettledMaxTierLandingFrames: number;
  worstSettledMaxRepackLandingFrames: number;
  worstSettledMaxMountLandingFrames: number;
  maxRepackQueueFrames: number;
  maxRepackPackFrames: number;
  maxRepackIncrementalLandingFrames: number;
  maxRepackFullLandingFrames: number;
  repackIncrementalLandedCount: number;
  repackFullLandedCount: number;
  incrementalBatchPacks: number;
  incrementalPacksOnSkipFrame: number;
  priorityTypesMax: number;
  priorityDeferSkip: number;
  priorityDeferBudget: number;
  priorityPacked: number;
  fullBatchPacks: number;
  nonAtlasFullBatchPacks: number;
  nonAtlasStructuralFullBatchPacks: number;
  nonAtlasLodOnlyFullBatchPacks: number;
  atlasFullBatchPacks: number;
  incrementalPackItemVisits: number;
  fullPackItemVisits: number;
  incrementalVisitBound: number;
  lodBlocksSorts: number;
  blockCacheSize: number;
  blockCacheEvictions: number;
}

function emptyStats(destroyed = 0): K7WindowStats {
  return {
    k7Blocks: 0,
    k7BuildingBlocks: 0,
    k7AliveBlocks: 0,
    k7NonBuildingBlocks: 0,
    partsTotal: 0,
    partsDead: 0,
    pending: 0,
    collapsed: 0,
    destroyedCells: destroyed,
    failedBlocks: 0,
    failedZeroBlocks: 0,
    aliveLoadBearing: 0,
    tierChangeCount: 0,
    pendingSelOps: 0,
    maxSelOpsPerFrame: 0,
    repackBudgetOverruns: 0,
    maxDirtyBatchPacksPerFrame: 0,
    idleHosts: 0,
    ledgerKeysVisited: 0,
    selOpsApplied: 0,
    selectionKeyMismatch: 0,
    hostCapDrops: 0,
    tierLandedCount: 0,
    pendingLodPacks: 0,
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
    incrementalBatchPacks: 0,
    incrementalPacksOnSkipFrame: 0,
    priorityTypesMax: 0,
    priorityDeferSkip: 0,
    priorityDeferBudget: 0,
    priorityPacked: 0,
    fullBatchPacks: 0,
    nonAtlasFullBatchPacks: 0,
    nonAtlasStructuralFullBatchPacks: 0,
    nonAtlasLodOnlyFullBatchPacks: 0,
    atlasFullBatchPacks: 0,
    incrementalPackItemVisits: 0,
    fullPackItemVisits: 0,
    incrementalVisitBound: 0,
    lodBlocksSorts: 0,
    blockCacheSize: 0,
    blockCacheEvictions: 0,
  };
}

interface PendingSelOp {
  key: string;
  extId: number;
  targetTier: number;
  repackOnly: boolean;
  hostKey: string;
  queuedFrame: number;
}

interface PendingLodLanding {
  key: string;
  extId: number;
  host: K7TileHost;
  targetTier: number;
  queuedFrame: number;
  repackOnly: boolean;
  registeredSeq: number;
  appliedFrame: number;
}

/** L3 K7 层：4 档 LOD（k7/k7-low/k7-mid/aggregate-box，bands 260/1500/2500/3000m）由 lodEngine 选档 + 视锥剔除，本类按 selection/visibility diff 挂载/卸载 tier0|1 host。 */
const K7_VIS_QUIET_FRAMES = 60;
const K7_SEL_OP_BUDGET = 24;
const K7_SEL_OP_TIME_MS = 3;
const K7_HOST_IDLE_TTL_FRAMES = 240;
const K7_PACK_STRIDE = 3;
const K7_PACK_TIME_MS = 8;
const LODMOUNT_STRUCT_OP_TIME_MS = 6;
const K7_HEAVY_BACKLOG = 8;
const K7_HOST_HARD_CAP = 32;

export class K7Layer {
  readonly destroyedCells = new Set<string>();
  readonly seed: number;
  readonly level: DemoLevel;
  private ledger: DestroyLedger | null;
  private readonly scene: THREE.Scene;
  private district: District;
  private readonly hosts = new Map<string, K7TileHost>();
  private readonly hostByKey = new Map<string, K7TileHost>();
  private readonly activeKeySet = new Set<string>();
  private readonly specByKey = new Map<string, WindowBlock>();
  private focusX = 0;
  private focusZ = 0;
  private rubbleLimit = DEFAULT_RUBBLE_LIMIT;
  private rubbleIntensity = DEFAULT_RUBBLE_INTENSITY;
  private retiredHostWrites = 0;
  private releaseSyncCalls = 0;
  private signCacheKey = -1;
  private signCache: { retailDerived: boolean; signParts: number; signColorHex: string } | null = null;
  private sharedAssets: GenSharedAssets | null = null;
  private lastSelectionVersion = -1;
  private lastVisibilityVersion = -1;
  private lastFocusX = NaN;
  private lastFocusZ = NaN;
  private batchesTotal = 0;
  private pendingVisKeys = new Set<string>();
  private visQuietFrames = 0;
  private pendingSelOps = new Map<string, PendingSelOp>();
  private selOpsScratch: PendingSelOp[] = [];
  private pendingLanding = new Map<string, PendingLodLanding>();
  private lastLodView: K7LodView | null = null;
  private frameSeq = 0;
  private tierLandedCount = 0;
  private maxTierLandingFrames = 0;
  private maxRepackLandingFrames = 0;
  private maxMountLandingFrames = 0;
  private lastSettledMaxTierLandingFrames = 0;
  private lastSettledMaxRepackLandingFrames = 0;
  private lastSettledMaxMountLandingFrames = 0;
  private worstSettledMaxTierLandingFrames = 0;
  private worstSettledMaxRepackLandingFrames = 0;
  private worstSettledMaxMountLandingFrames = 0;
  private maxRepackQueueFrames = 0;
  private maxRepackPackFrames = 0;
  private maxRepackIncrementalLandingFrames = 0;
  private maxRepackFullLandingFrames = 0;
  private repackIncrementalLandedCount = 0;
  private repackFullLandedCount = 0;
  private episodeLandedCount = 0;
  private desiredHostedKeys = new Set<string>();
  private deferredHostCapKeys = new Map<string, number>();
  private hostCapDrops = 0;
  private hostCapWarned = false;
  private lastSelectionKeyMismatch = 0;
  private packTick = 0;
  private selOpsApplied = 0;
  private maxSelOpsPerFrame = 0;
  private tierChangeCount = 0;
  private repackBudgetOverruns = 0;
  private maxDirtyBatchPacksPerFrame = 0;

  mountCalls = 0;
  unmountCalls = 0;
  rebuilding = 0;
  buildCount = 0;
  lastBuildMs = 0;
  impactCount = 0;
  drawCount = 0;

  constructor(
    scene: THREE.Scene,
    district: District,
    seed = LAYOUT_SEED,
    level: DemoLevel = 3,
    ledger: DestroyLedger | null = null,
  ) {
    this.scene = scene;
    this.district = district;
    this.seed = seed;
    this.level = level;
    this.ledger = ledger;
    this.sharedAssets = createGenSharedAssets();
  }

  setLedger(ledger: DestroyLedger | null): void {
    this.ledger = ledger;
    this.signCache = null;
    this.signCacheKey = -1;
    for (const host of this.hosts.values()) {
      host.ledger = ledger;
      host.markLedgerAllDirty();
    }
  }

  get districtName(): District {
    return this.district;
  }

  get genSharedAssets(): GenSharedAssets | null {
    return this.sharedAssets;
  }

  async collectWarmupMaterials(): Promise<THREE.Material[]> {
    const mats: THREE.Material[] = [];
    const seen = new Set<THREE.Material>();
    const add = (mat: any) => {
      if (!mat) return;
      if (Array.isArray(mat)) {
        for (const m of mat) add(m);
        return;
      }
      if (seen.has(mat)) return;
      seen.add(mat);
      mats.push(mat);
    };
    const shared = this.sharedAssets?.mats;
    applyK7MaterialSideRules(shared);
    if (shared) for (const mat of Object.values(shared)) add(mat);
    for (const host of this.hosts.values()) {
      const hostMats = await host.collectWarmupMaterials();
      for (const mat of hostMats) add(mat);
    }
    return mats;
  }

  get blocksSpec(): readonly WindowBlock[] {
    return [...this.specByKey.values()];
  }

  get activeHostCount(): number {
    let n = 0;
    for (const host of this.hosts.values()) if (host.activeCount > 0) n += 1;
    return n;
  }

  get activeKeyCount(): number {
    return this.activeKeySet.size;
  }

  activeKeyList(): string[] {
    return [...this.activeKeySet];
  }

  hasActiveKey(key: string): boolean {
    return this.activeKeySet.has(key);
  }

  get ledgerWriteCount(): number {
    let n = this.retiredHostWrites;
    for (const host of this.hosts.values()) n += host.ledgerWrites;
    return n;
  }

  get releaseSyncCallCount(): number {
    return this.releaseSyncCalls;
  }

  hostSummaries(): Array<Record<string, unknown>> {
    return [...this.hosts.values()].map((h) => ({ ...h.summary() }));
  }

  /** LOD 应用：selection 差异按帧预算摊销挂载/卸载（≤24 op/帧，先挂后卸）；脏批按帧预算重打包（≤30% live batches），force/teleport 全量。 */
  applyLod(selection: LodSelectionOut, result: LodResult, view: K7LodView, force = false, cameraStatic = false, cameraReturned = false): void {
    const started = performance.now();
    this.frameSeq += 1;
    this.lastLodView = view;
    this.ageIdleHosts();
    const versionChanged = selection.selectionVersion !== this.lastSelectionVersion;
    if (versionChanged) {
      this.enqueueSelectionOps(selection, view);
      this.lastSelectionVersion = selection.selectionVersion;
    }
    const selChanged = versionChanged || this.pendingSelOps.size > 0;
    const visChanged = result.visibilityVersion !== this.lastVisibilityVersion;
    let totalLive = 0;
    let hadPending = false;
    for (const host of this.hosts.values()) {
      totalLive += host.liveBatchCount;
      if (host.hasPendingDirty()) hadPending = true;
    }
    const hasPendingVis = this.pendingVisKeys.size > 0;
    const focusMoved = Number.isFinite(this.lastFocusX)
      ? Math.hypot(selection.focusX - this.lastFocusX, selection.focusZ - this.lastFocusZ)
      : Number.POSITIVE_INFINITY;
    const teleported = focusMoved > LOD_SECTOR_METERS;
    if (force || teleported) this.reclaimIdleHosts();
    if (!selChanged && !visChanged && !hadPending && !hasPendingVis) {
      this.resolveLandings();
      this.settleLandingEpisode();
      for (const host of this.hosts.values()) host.accountSkippedBatches();
      this.batchesTotal += totalLive;
      this.lastFocusX = selection.focusX;
      this.lastFocusZ = selection.focusZ;
      this.lastBuildMs = performance.now() - started;
      return;
    }
    const dirtyHosts = new Set<K7TileHost>();
    const dirtyKeysByHost = new Map<K7TileHost, string[]>();
    const markHostKey = (host: K7TileHost, key: string): void => {
      dirtyHosts.add(host);
      const list = dirtyKeysByHost.get(host);
      if (list) list.push(key);
      else dirtyKeysByHost.set(host, [key]);
    };
    if (selChanged) {
      const ops = this.selOpsScratch;
      ops.length = 0;
      for (const op of this.pendingSelOps.values()) ops.push(op);
      const rank = (o: PendingSelOp): number => {
        if (o.repackOnly) return 0;
        const hosted = o.targetTier >= 0 && o.targetTier <= K7_HOST_MAX_TIER;
        return hosted ? 1 + o.targetTier : 3;
      };
      const compareOps = (a: PendingSelOp, b: PendingSelOp): number => {
        const ra = rank(a);
        const rb = rank(b);
        if (ra !== rb) return ra - rb;
        return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
      };
      let applied = 0;
      const registerLanding = (op: PendingSelOp, host: K7TileHost, targetTier: number): void => {
        const existing = this.pendingLanding.get(op.key);
        const queuedFrame = existing && existing.host === host ? existing.queuedFrame : op.queuedFrame;
        this.pendingLanding.set(op.key, {
          key: op.key,
          extId: op.extId,
          host,
          targetTier,
          queuedFrame,
          repackOnly: op.repackOnly,
          registeredSeq: host.packedSeqOf(op.key),
          appliedFrame: this.frameSeq,
        });
      };
      const markLandedNow = (queuedFrame: number, repackOnly: boolean): void =>
        this.markLandingLanded(queuedFrame, repackOnly);
      const applyOp = (op: PendingSelOp): boolean => {
        const tierNow = view.tierOf(op.extId);
        const hosted = tierNow >= 0 && tierNow <= K7_HOST_MAX_TIER;
        if (hosted) this.desiredHostedKeys.add(op.key);
        else this.desiredHostedKeys.delete(op.key);
        if (op.repackOnly) {
          const host = this.hostByKey.get(op.key);
          if (hosted && host) {
            markHostKey(host, op.key);
            this.tierChangeCount += 1;
            registerLanding(op, host, tierNow);
          } else if (!hosted && host) {
            this.pendingLanding.delete(op.key);
            this.unmountExt(op.extId);
            this.tierChangeCount += 1;
            markLandedNow(op.queuedFrame, op.repackOnly);
          }
          this.pendingSelOps.delete(op.key);
          applied += 1;
          this.selOpsApplied += 1;
          return true;
        }
        if (hosted) {
          const hadHost = this.hostByKey.has(op.key);
          if (!hadHost) {
            const mounted = this.mountExt(op.extId, op.key, view);
            if (mounted === "mounted") {
              const host = this.hostByKey.get(op.key);
              if (host) {
                markHostKey(host, op.key);
                registerLanding(op, host, tierNow);
              }
              this.tierChangeCount += 1;
            } else if (mounted === "cap") {
              this.hostCapDrops += 1;
              this.deferredHostCapKeys.set(op.key, op.extId);
              if (!this.hostCapWarned) {
                this.hostCapWarned = true;
                console.warn(
                  `[k7Layer] host hard cap ${K7_HOST_HARD_CAP} reached with no idle host; deferred mount for ${op.key}`,
                );
              }
              this.pendingSelOps.delete(op.key);
              return false;
            }
          } else {
            const host = this.hostByKey.get(op.key);
            if (host) markHostKey(host, op.key);
          }
        } else {
          const hadHost = this.hostByKey.has(op.key);
          if (hadHost) {
            this.pendingLanding.delete(op.key);
            this.unmountExt(op.extId);
            this.tierChangeCount += 1;
            markLandedNow(op.queuedFrame, op.repackOnly);
          }
        }
        this.pendingSelOps.delete(op.key);
        applied += 1;
        this.selOpsApplied += 1;
        return true;
      };
      const fullDrainOps = force || teleported;
      if (fullDrainOps) {
        ops.sort(compareOps);
        for (let i = 0; i < ops.length; i += 1) {
          const op = ops[i];
          if (this.pendingSelOps.has(op.key)) applyOp(op);
        }
      } else {
        const structural: PendingSelOp[] = [];
        const repackOnlyOps: PendingSelOp[] = [];
        for (const op of ops) {
          if (!op.repackOnly) {
            structural.push(op);
            continue;
          }
          if (this.hostByKey.has(op.key)) repackOnlyOps.push(op);
        }
        const rankStructural = (o: PendingSelOp): number => {
          const hosted = o.targetTier >= 0 && o.targetTier <= K7_HOST_MAX_TIER;
          if (!hosted) return 0;
          return 1 + o.targetTier;
        };
        structural.sort((a, b) => {
          const ra = rankStructural(a);
          const rb = rankStructural(b);
          if (ra !== rb) return ra - rb;
          return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
        });
        let structuralApplied = 0;
        for (let i = 0; i < structural.length && structuralApplied < K7_SEL_OP_BUDGET; i += 1) {
          if (structuralApplied > 0 && performance.now() - started > LODMOUNT_STRUCT_OP_TIME_MS) break;
          const op = structural[i];
          if (!this.pendingSelOps.has(op.key)) continue;
          applyOp(op);
          structuralApplied += 1;
        }
        if (repackOnlyOps.length > 0) {
          repackOnlyOps.sort((a, b) => {
            if (a.hostKey !== b.hostKey) return a.hostKey < b.hostKey ? -1 : 1;
            const ra = a.targetTier;
            const rb = b.targetTier;
            if (ra !== rb) return ra - rb;
            return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
          });
          let repackApplied = 0;
          for (let i = 0; i < repackOnlyOps.length && repackApplied < K7_SEL_OP_BUDGET; i += 1) {
            if (repackApplied > 0 && performance.now() - started > K7_PACK_TIME_MS) break;
            const op = repackOnlyOps[i];
            if (!this.pendingSelOps.has(op.key)) continue;
            applyOp(op);
            repackApplied += 1;
          }
        }
      }
      if (applied > this.maxSelOpsPerFrame) this.maxSelOpsPerFrame = applied;
      if (this.pendingSelOps.size === 0) {
        let mismatch = 0;
        for (const key of this.activeKeySet) if (!this.desiredHostedKeys.has(key)) mismatch += 1;
        for (const key of this.desiredHostedKeys) if (!this.activeKeySet.has(key)) mismatch += 1;
        this.lastSelectionKeyMismatch = mismatch;
        this.signCache = null;
        this.signCacheKey = -1;
      }
    }
    if (visChanged) {
      // R9-P4：视锥可见性变化不会改变任何 batch 的打包内容（k7TileHost 打包只用 tierOf；visibleOf 仅统计用）→
      // 不再进 pendingVisKeys（r1 profile 实证：旋转中 quietFlush/settle 把可见性脏批 repack → 卡 1.2~3.5s）。
      // 只记版本号，不做任何 repack。
      this.lastVisibilityVersion = result.visibilityVersion;
    }
    if (visChanged) this.visQuietFrames = 0;
    else if (this.pendingVisKeys.size > 0) this.visQuietFrames += 1;
    else this.visQuietFrames = 0;
    const settle = !selChanged && ((!visChanged && cameraStatic) || cameraReturned);
    const drainDue = force || selChanged || settle || teleported;
    const quietFlush = this.pendingVisKeys.size > 0 && this.visQuietFrames >= K7_VIS_QUIET_FRAMES;
    const shouldFlushVis = this.pendingVisKeys.size > 0 && (drainDue || quietFlush);
    const shouldDrain = drainDue || shouldFlushVis || hadPending;
    if (shouldFlushVis) {
      for (const key of this.pendingVisKeys) {
        const host = this.hostByKey.get(key);
        if (host) markHostKey(host, key);
      }
      this.pendingVisKeys.clear();
      this.visQuietFrames = 0;
    }
    this.lastFocusX = selection.focusX;
    this.lastFocusZ = selection.focusZ;
    if (!shouldDrain) {
      for (const host of this.hosts.values()) host.accountSkippedBatches();
      this.batchesTotal += totalLive;
      this.lastBuildMs = performance.now() - started;
      return;
    }
    for (const host of this.hosts.values()) {
      if (host.hasPendingDirty()) dirtyHosts.add(host);
    }
    // R9-P3：settle 不再一次性 fullDrain（r1 profile 实证：settle 全量排空 → 3.5s 连续卡顿帧 520/1200/1494/867/480ms）；改为同 quietFlush 一样按帧预算摊销（≤30% live batches/帧），只有 force/teleported 才全量。
    const fullDrain = force || teleported;
    const framePackBudget = fullDrain ? -1 : Math.max(1, Math.floor(0.3 * totalLive));
    let remaining = framePackBudget;
    for (const host of dirtyHosts) {
      if (this.hosts.get(l3TileKeyOf(host.tx, host.tz)) !== host) continue;
      host.setLodView(view);
    }
    for (const host of dirtyHosts) {
      if (this.hosts.get(l3TileKeyOf(host.tx, host.tz)) !== host) continue;
      const keys = dirtyKeysByHost.get(host);
      if (keys && keys.length > 0) host.markLodDirtyForKeys(keys);
    }
    this.packTick += 1;
    const heavyBacklog = this.pendingSelOps.size > K7_HEAVY_BACKLOG;
    const skipPackFrame = heavyBacklog && !fullDrain && this.packTick % K7_PACK_STRIDE !== 0;
    let packsBefore = 0;
    for (const host of this.hosts.values()) packsBefore += host.dirtyBatchPackTotal;
    const packTimeMs = fullDrain ? -1 : K7_PACK_TIME_MS;
    const repackPriorityKeys = new Map<string, number>();
    for (const [key, entry] of this.pendingLanding) repackPriorityKeys.set(key, entry.queuedFrame);
    for (const host of dirtyHosts) {
      if (this.hosts.get(l3TileKeyOf(host.tx, host.tz)) !== host) continue;
      const isFullHost = fullDrain || host.hasFullDirty();
      const skipFull = skipPackFrame && isFullHost;
      if (skipFull && !host.hasIncrementalDirty()) continue;
      const hostBudget = isFullHost ? remaining : -1;
      const used = host.finishBatch(hostBudget, packTimeMs, skipFull, repackPriorityKeys);
      if (remaining >= 0 && isFullHost) remaining = Math.max(0, remaining - used);
    }
    let packsAfter = 0;
    for (const host of this.hosts.values()) packsAfter += host.dirtyBatchPackTotal;
    const framePacks = packsAfter - packsBefore;
    if (framePacks > this.maxDirtyBatchPacksPerFrame) this.maxDirtyBatchPacksPerFrame = framePacks;
    if (!fullDrain && framePacks > Math.max(1, Math.floor(0.3 * totalLive))) this.repackBudgetOverruns += 1;
    this.resolveLandings();
    this.settleLandingEpisode();
    let finalLive = 0;
    for (const host of this.hosts.values()) {
      finalLive += host.liveBatchCount;
      const hostSkipped = !dirtyHosts.has(host) || (skipPackFrame && (fullDrain || host.hasFullDirty()));
      if (hostSkipped) host.accountSkippedBatches();
    }
    this.batchesTotal += finalLive;
    if (selChanged) {
      this.signCache = null;
      this.signCacheKey = -1;
    }
    this.collectDestroyed();
    this.distributeRubbleLimits();
    this.lastBuildMs = performance.now() - started;
  }

  private markLandingLanded(queuedFrame: number, repackOnly: boolean): void {
    this.tierLandedCount += 1;
    this.episodeLandedCount += 1;
    const frames = Math.max(0, this.frameSeq - queuedFrame);
    if (frames > this.maxTierLandingFrames) this.maxTierLandingFrames = frames;
    if (repackOnly) {
      if (frames > this.maxRepackLandingFrames) this.maxRepackLandingFrames = frames;
    } else if (frames > this.maxMountLandingFrames) {
      this.maxMountLandingFrames = frames;
    }
  }

  private settleLandingEpisode(): void {
    if (this.pendingSelOps.size > 0 || this.pendingLanding.size > 0) return;
    for (const host of this.hosts.values()) if (host.hasPendingDirty()) return;
    if (this.episodeLandedCount <= 0) return;
    this.lastSettledMaxTierLandingFrames = this.maxTierLandingFrames;
    this.lastSettledMaxRepackLandingFrames = this.maxRepackLandingFrames;
    this.lastSettledMaxMountLandingFrames = this.maxMountLandingFrames;
    if (this.maxTierLandingFrames > this.worstSettledMaxTierLandingFrames) {
      this.worstSettledMaxTierLandingFrames = this.maxTierLandingFrames;
    }
    if (this.maxRepackLandingFrames > this.worstSettledMaxRepackLandingFrames) {
      this.worstSettledMaxRepackLandingFrames = this.maxRepackLandingFrames;
    }
    if (this.maxMountLandingFrames > this.worstSettledMaxMountLandingFrames) {
      this.worstSettledMaxMountLandingFrames = this.maxMountLandingFrames;
    }
    this.maxTierLandingFrames = 0;
    this.maxRepackLandingFrames = 0;
    this.maxMountLandingFrames = 0;
    this.episodeLandedCount = 0;
  }

  private resolveLandings(): void {
    if (this.pendingLanding.size === 0) return;
    for (const [key, entry] of [...this.pendingLanding]) {
      const host = entry.host;
      const hostAlive = this.hosts.get(l3TileKeyOf(host.tx, host.tz)) === host;
      if (!hostAlive || !this.hostByKey.has(key)) {
        this.pendingLanding.delete(key);
        this.markLandingLanded(entry.queuedFrame, entry.repackOnly);
        continue;
      }
      const packed = host.packedTierOf(key);
      const packedSeq = host.packedSeqOf(key);
      if (packedSeq > entry.registeredSeq && (packed === entry.targetTier || packed === -1)) {
        if (entry.repackOnly) {
          const qf = Math.max(0, entry.appliedFrame - entry.queuedFrame);
          const pf = Math.max(0, this.frameSeq - entry.appliedFrame);
          if (qf > this.maxRepackQueueFrames) this.maxRepackQueueFrames = qf;
          if (pf > this.maxRepackPackFrames) this.maxRepackPackFrames = pf;
          const inc = host.lastPackIncrementalOf(key);
          if (inc === true) {
            this.repackIncrementalLandedCount += 1;
            if (pf > this.maxRepackIncrementalLandingFrames) this.maxRepackIncrementalLandingFrames = pf;
          } else {
            this.repackFullLandedCount += 1;
            if (pf > this.maxRepackFullLandingFrames) this.maxRepackFullLandingFrames = pf;
          }
        }
        this.pendingLanding.delete(key);
        this.markLandingLanded(entry.queuedFrame, entry.repackOnly);
      }
    }
  }

  private enqueueSelectionOps(selection: LodSelectionOut, view: K7LodView): void {
    const enqueue = (extId: number, targetTier: number): void => {
      const key = this.extKeyOf(extId);
      const col = lodColOfExtId(extId);
      const row = lodRowOfExtId(extId);
      const tile = l3TileOfCell(col, row);
      const hostKey = l3TileKeyOf(tile.tx, tile.tz);
      const queuedFrame = this.pendingSelOps.get(key)?.queuedFrame ?? this.frameSeq;
      this.deferredHostCapKeys.delete(key);
      const hosted = targetTier >= 0 && targetTier <= K7_HOST_MAX_TIER;
      if (hosted) this.desiredHostedKeys.add(key);
      else this.desiredHostedKeys.delete(key);
      const mounted = this.hostByKey.has(key);
      if (hosted === mounted) {
        if (hosted) this.pendingSelOps.set(key, { key, extId, targetTier, repackOnly: true, hostKey, queuedFrame });
        else this.pendingSelOps.delete(key);
        return;
      }
      this.pendingSelOps.set(key, { key, extId, targetTier, repackOnly: false, hostKey, queuedFrame });
    };
    for (let i = 0; i < selection.removedCount; i += 1) enqueue(selection.removed[i], -1);
    for (let i = 0; i < selection.changedTierCount; i += 1) {
      const extId = selection.changedTier[i];
      const tier = view.tierOf(extId);
      enqueue(extId, tier >= 0 && tier <= K7_HOST_MAX_TIER ? tier : -1);
    }
    for (let i = 0; i < selection.addedCount; i += 1) {
      const extId = selection.added[i];
      const tier = view.tierOf(extId);
      enqueue(extId, tier >= 0 && tier <= K7_HOST_MAX_TIER ? tier : -1);
    }
    if (this.deferredHostCapKeys.size > 0) {
      for (const [key, extId] of [...this.deferredHostCapKeys]) {
        this.deferredHostCapKeys.delete(key);
        const tier = view.tierOf(extId);
        enqueue(extId, tier >= 0 && tier <= K7_HOST_MAX_TIER ? tier : -1);
      }
    }
  }

  private ageIdleHosts(): void {
    let disposed = 0;
    for (const host of this.hosts.values()) {
      if (host.activeCount > 0) {
        host.idleFrames = 0;
        continue;
      }
      host.idleFrames += 1;
      if (host.idleFrames > K7_HOST_IDLE_TTL_FRAMES && disposed < 1) {
        this.disposeHost(host);
        disposed += 1;
      }
    }
  }

  private reclaimIdleHosts(): void {
    for (const host of [...this.hosts.values()]) {
      if (host.activeCount === 0) this.disposeHost(host);
    }
  }

  private evictIdleHostForCap(): void {
    let victim: K7TileHost | null = null;
    for (const host of this.hosts.values()) {
      if (host.activeCount > 0) continue;
      if (!victim || host.idleFrames > victim.idleFrames) victim = host;
    }
    if (victim) this.disposeHost(victim);
  }

  private extKeyOf(extId: number): string {
    return `b:${lodColOfExtId(extId)},${lodRowOfExtId(extId)}`;
  }

  private mountExt(extId: number, key: string, view: K7LodView): "mounted" | "cap" | "skipped" {
    if (this.hostByKey.has(key)) return "skipped";
    const col = lodColOfExtId(extId);
    const row = lodRowOfExtId(extId);
    const spec = windowBlockSpecAt(this.seed, col, row);
    if (!spec) return "skipped";
    const { tx, tz } = l3TileOfCell(col, row);
    const hkey = l3TileKeyOf(tx, tz);
    let host = this.hosts.get(hkey);
    if (!host) {
      if (this.hosts.size >= K7_HOST_HARD_CAP) this.evictIdleHostForCap();
      if (this.hosts.size >= K7_HOST_HARD_CAP) return "cap";
      host = new K7TileHost(this.scene, this.seed, tx, tz, spec.district, this.ledger, this.sharedAssets);
      host.setLodView(view);
      this.hosts.set(hkey, host);
    } else {
      host.setSceneActive(true);
    }
    host.enterBlock(key, spec, true);
    this.hostByKey.set(key, host);
    this.activeKeySet.add(key);
    this.specByKey.set(key, spec);
    this.mountCalls += 1;
    return "mounted";
  }

  private unmountExt(extId: number): void {
    const key = this.extKeyOf(extId);
    const host = this.hostByKey.get(key);
    if (host) {
      if (host.hasLedgerDirty(key)) {
        host.syncLedgerKey(key);
        this.releaseSyncCalls += 1;
      }
      host.exitBlock(key, true);
      if (host.activeCount === 0) {
        host.idleFrames = 0;
        host.setSceneActive(false);
      }
    }
    this.hostByKey.delete(key);
    this.activeKeySet.delete(key);
    this.specByKey.delete(key);
    this.unmountCalls += 1;
  }

  private disposeHost(host: K7TileHost): void {
    if (host.hasDirtyLedger()) {
      host.syncLedgerDirty();
      this.releaseSyncCalls += 1;
    }
    for (const key of host.destroyedCells) this.destroyedCells.add(key);
    this.retiredHostWrites += host.ledgerWrites;
    host.dispose();
    const hkey = l3TileKeyOf(host.tx, host.tz);
    if (this.hosts.get(hkey) === host) this.hosts.delete(hkey);
  }

  private collectDestroyed(): void {
    for (const host of this.hosts.values()) {
      for (const key of host.destroyedCells) this.destroyedCells.add(key);
    }
  }

  private distributeRubbleLimits(): void {
    const activeHosts = this.activeHostCount;
    const total = Math.max(0, Math.floor(this.rubbleLimit));
    const base = activeHosts > 0 ? Math.floor(total / activeHosts) : 0;
    let remainder = activeHosts > 0 ? total - base * activeHosts : 0;
    for (const host of this.hosts.values()) {
      if (host.activeCount === 0) {
        host.setRubbleLimit(0, this.rubbleIntensity);
        continue;
      }
      let quota = base;
      if (base === 0) {
        quota = remainder > 0 ? 1 : 0;
      } else if (remainder > 0) {
        quota = base + 1;
      }
      if (remainder > 0) remainder -= 1;
      host.setRubbleLimit(quota, this.rubbleIntensity);
    }
  }

  /** 账本变化后：active key 若已 collapsed（如 off 区 damageEntity）立即替换为废墟 + rubble/mound。 */
  refreshFromLedger(): number {
    let writes = 0;
    for (const host of this.hosts.values()) writes += host.reconcileFromLedger();
    this.signCache = null;
    this.collectDestroyed();
    return writes;
  }

  syncLedger(): number {
    let writes = 0;
    for (const host of this.hosts.values()) writes += host.syncLedger();
    this.signCache = null;
    this.collectDestroyed();
    return writes;
  }

  tick(dt: number, cameraWorld: { x: number; y: number; z: number }): number {
    let writes = 0;
    for (const host of this.hosts.values()) {
      if (host.activeCount === 0) continue;
      writes += host.tick(dt, cameraWorld);
    }
    this.collectDestroyed();
    return writes;
  }

  drawDamageLayers(cameraWorld: { x: number; y: number; z: number }): void {
    this.drawCount += 1;
    for (const host of this.hosts.values()) {
      if (host.activeCount === 0) continue;
      host.drawDamageLayers(cameraWorld);
    }
  }

  private hostContains(host: K7TileHost, x: number, z: number, pad: number): boolean {
    const minX = host.originX + FULL_GRID_ORIGIN - pad;
    const maxX = minX + 1024 + pad * 2;
    const minZ = host.originZ + FULL_GRID_ORIGIN - pad;
    const maxZ = minZ + 1024 + pad * 2;
    return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
  }

  impactAtWorld(
    worldCenter: { x: number; y?: number; z: number },
    d: number,
    vertical: number,
    info: unknown,
  ): number {
    let writes = 0;
    const pad = Math.max(0, d) + 32;
    for (const host of this.hosts.values()) {
      if (!this.hostContains(host, worldCenter.x, worldCenter.z, pad)) continue;
      const local = {
        x: worldCenter.x - host.originX,
        y: worldCenter.y ?? 0,
        z: worldCenter.z - host.originZ,
      };
      writes += host.impactAtLocal(local, d, vertical, info);
    }
    this.collectDestroyed();
    return writes;
  }

  stamp(worldCenter: { x: number; z: number }, yaw: number, h: number, d: number, power: number, shoeShape: unknown): void {
    for (const host of this.hosts.values()) {
      if (!this.hostContains(host, worldCenter.x, worldCenter.z, d)) continue;
      host.stampLocal({ x: worldCenter.x - host.originX, z: worldCenter.z - host.originZ }, yaw, h, d, power, shoeShape);
    }
  }

  reset(x: number, z: number): void {
    this.focusX = x;
    this.focusZ = z;
    for (const host of [...this.hosts.values()]) {
      this.retiredHostWrites += host.ledgerWrites;
      host.dispose();
    }
    this.hosts.clear();
    this.hostByKey.clear();
    this.activeKeySet.clear();
    this.specByKey.clear();
    this.signCache = null;
    this.signCacheKey = -1;
    this.lastSelectionVersion = -1;
    this.lastVisibilityVersion = -1;
    this.lastFocusX = NaN;
    this.lastFocusZ = NaN;
    this.batchesTotal = 0;
    this.pendingVisKeys.clear();
    this.pendingSelOps.clear();
    this.desiredHostedKeys.clear();
    this.deferredHostCapKeys.clear();
    this.hostCapDrops = 0;
    this.hostCapWarned = false;
    this.lastSelectionKeyMismatch = 0;
    this.packTick = 0;
    this.selOpsApplied = 0;
    this.maxSelOpsPerFrame = 0;
    this.tierChangeCount = 0;
    this.repackBudgetOverruns = 0;
    this.maxDirtyBatchPacksPerFrame = 0;
    this.pendingLanding.clear();
    this.lastLodView = null;
    this.frameSeq = 0;
    this.tierLandedCount = 0;
    this.maxTierLandingFrames = 0;
    this.maxRepackLandingFrames = 0;
    this.maxMountLandingFrames = 0;
    this.lastSettledMaxTierLandingFrames = 0;
    this.lastSettledMaxRepackLandingFrames = 0;
    this.lastSettledMaxMountLandingFrames = 0;
    this.worstSettledMaxTierLandingFrames = 0;
    this.worstSettledMaxRepackLandingFrames = 0;
    this.worstSettledMaxMountLandingFrames = 0;
    this.maxRepackQueueFrames = 0;
    this.maxRepackPackFrames = 0;
    this.maxRepackIncrementalLandingFrames = 0;
    this.maxRepackFullLandingFrames = 0;
    this.repackIncrementalLandedCount = 0;
    this.repackFullLandedCount = 0;
    this.episodeLandedCount = 0;
    clearGlobalK7BlockCache();
    this.destroyedCells.clear();
    this.mountCalls = 0;
    this.unmountCalls = 0;
    this.impactCount = 0;
    this.drawCount = 0;
    this.buildCount += 1;
    this.rebuilding += 1;
    this.lastBuildMs = 0;
  }

  setDistrictAndRebuild(x: number, z: number, district: District): number {
    this.district = district;
    this.reset(x, z);
    return 0;
  }

  debrisCount(): number {
    let n = 0;
    for (const host of this.hosts.values()) n += host.debrisCount();
    return n;
  }

  setRubbleLimit(limit: number, intensity?: number): boolean {
    this.rubbleLimit = normalizeRubbleLimit(limit, this.rubbleLimit);
    this.rubbleIntensity = normalizeRubbleIntensity(intensity, this.rubbleIntensity);
    this.distributeRubbleLimits();
    return true;
  }

  private statsWithHosts(): K7WindowStats {
    const out = emptyStats(this.destroyedCells.size);
    for (const host of this.hosts.values()) {
      const st = host.stats();
      out.k7Blocks += st.k7Blocks;
      out.k7BuildingBlocks += st.k7BuildingBlocks;
      out.k7AliveBlocks += st.k7AliveBlocks;
      out.k7NonBuildingBlocks += st.k7NonBuildingBlocks;
      out.partsTotal += st.partsTotal;
      out.partsDead += st.partsDead;
      out.pending += st.pending;
      out.collapsed += st.collapsed;
      out.failedBlocks += st.failedBlocks;
      out.failedZeroBlocks += st.failedZeroBlocks;
      out.aliveLoadBearing += st.aliveLoadBearing;
      if (host.activeCount === 0) out.idleHosts += 1;
      out.ledgerKeysVisited += host.ledgerKeysVisitedTotal;
      out.incrementalBatchPacks += st.incrementalBatchPacks ?? 0;
      out.incrementalPacksOnSkipFrame += st.incrementalPacksOnSkipFrame ?? 0;
      if ((st.priorityTypesMax ?? 0) > out.priorityTypesMax) out.priorityTypesMax = st.priorityTypesMax ?? 0;
      out.priorityDeferSkip += st.priorityDeferSkip ?? 0;
      out.priorityDeferBudget += st.priorityDeferBudget ?? 0;
      out.priorityPacked += st.priorityPacked ?? 0;
      out.fullBatchPacks += st.fullBatchPacks ?? 0;
      out.nonAtlasFullBatchPacks += st.nonAtlasFullBatchPacks ?? 0;
      out.nonAtlasStructuralFullBatchPacks += st.nonAtlasStructuralFullBatchPacks ?? 0;
      out.nonAtlasLodOnlyFullBatchPacks += st.nonAtlasLodOnlyFullBatchPacks ?? 0;
      out.atlasFullBatchPacks += st.atlasFullBatchPacks ?? 0;
      out.incrementalPackItemVisits += st.incrementalPackItemVisits ?? 0;
      out.fullPackItemVisits += st.fullPackItemVisits ?? 0;
      out.incrementalVisitBound += st.incrementalVisitBound ?? 0;
      out.lodBlocksSorts += st.lodBlocksSorts ?? 0;
    }
    const hostLod = this.lodStats();
    out.blockCacheSize = hostLod.blockCacheSize;
    out.blockCacheEvictions = hostLod.blockCacheEvictions;
    out.tierLandedCount = this.tierLandedCount;
    out.pendingLodPacks = this.pendingLanding.size;
    out.maxTierLandingFrames = this.maxTierLandingFrames;
    out.maxRepackLandingFrames = this.maxRepackLandingFrames;
    out.maxMountLandingFrames = this.maxMountLandingFrames;
    out.lastSettledMaxTierLandingFrames = this.lastSettledMaxTierLandingFrames;
    out.lastSettledMaxRepackLandingFrames = this.lastSettledMaxRepackLandingFrames;
    out.lastSettledMaxMountLandingFrames = this.lastSettledMaxMountLandingFrames;
    out.worstSettledMaxTierLandingFrames = this.worstSettledMaxTierLandingFrames;
    out.worstSettledMaxRepackLandingFrames = this.worstSettledMaxRepackLandingFrames;
    out.worstSettledMaxMountLandingFrames = this.worstSettledMaxMountLandingFrames;
    out.maxRepackQueueFrames = this.maxRepackQueueFrames;
    out.maxRepackPackFrames = this.maxRepackPackFrames;
    out.maxRepackIncrementalLandingFrames = this.maxRepackIncrementalLandingFrames;
    out.maxRepackFullLandingFrames = this.maxRepackFullLandingFrames;
    out.repackIncrementalLandedCount = this.repackIncrementalLandedCount;
    out.repackFullLandedCount = this.repackFullLandedCount;
    out.tierChangeCount = this.tierChangeCount;
    out.pendingSelOps = this.pendingSelOps.size;
    out.maxSelOpsPerFrame = this.maxSelOpsPerFrame;
    out.repackBudgetOverruns = this.repackBudgetOverruns;
    out.maxDirtyBatchPacksPerFrame = this.maxDirtyBatchPacksPerFrame;
    out.selOpsApplied = this.selOpsApplied;
    out.selectionKeyMismatch = this.lastSelectionKeyMismatch;
    out.hostCapDrops = this.hostCapDrops;
    return out;
  }

  stats(): K7WindowStats {
    return this.statsWithHosts();
  }

  lodStats(): {
    hostRepacks: number;
    hostUploads: number;
    hostUploadSlots: number;
    hostUploadRanges: number;
    syncLedgerCalls: number;
    syncLedgerDirtyAllHits: number;
    reconcileCalls: number;
    retireCalls: number;
    retireFallbackRepacks: number;
    retireInPlaceVisits: number;
    recomputeSignStatsCalls: number;
    refreshMeshesCalls: number;
    exitBlockRefreshCalls: number;
    hostsPendingDirty: number;
    packItemVisits: number;
    hiddenRedirectVisits: number;
    lowDropped: number;
    lowLeaks: number;
    blockBuilds: number;
    blockCacheHits: number;
    removeItemVisits: number;
    compactPartsVisits: number;
    batchPackCalls: number;
    dirtyBatchPacks: number;
    incrementalBatchPacks: number;
    fullBatchPacks: number;
    nonAtlasFullBatchPacks: number;
    nonAtlasStructuralFullBatchPacks: number;
    nonAtlasLodOnlyFullBatchPacks: number;
    atlasFullBatchPacks: number;
    incrementalPackItemVisits: number;
    fullPackItemVisits: number;
    incrementalVisitBound: number;
    lodBlocksSorts: number;
    blockCacheSize: number;
    blockCacheEvictions: number;
    skippedBatches: number;
    deferredBatchPacks: number;
    batchesTotal: number;
    dirtyBlocks: number;
    liveBatchMeshes: number;
    hostLiveBatches: number;
    packedByTier: number[];
    trisByTier: number[];
    visibleBlocksByTier: number[];
  } {
    let hostRepacks = 0;
    let hostUploads = 0;
    let hostUploadSlots = 0;
    let hostUploadRanges = 0;
    let syncLedgerCalls = 0;
    let syncLedgerDirtyAllHits = 0;
    let reconcileCalls = 0;
    let retireCalls = 0;
    let retireFallbackRepacks = 0;
    let retireInPlaceVisits = 0;
    let recomputeSignStatsCalls = 0;
    let refreshMeshesCalls = 0;
    let exitBlockRefreshCalls = 0;
    let hostsPendingDirty = 0;
    let packItemVisits = 0;
    let hiddenRedirectVisits = 0;
    let lowDropped = 0;
    let lowLeaks = 0;
    let blockBuilds = 0;
    let blockCacheHits = 0;
    let removeItemVisits = 0;
    let compactPartsVisits = 0;
    let batchPackCalls = 0;
    let dirtyBatchPacks = 0;
    let incrementalBatchPacks = 0;
    let fullBatchPacks = 0;
    let nonAtlasFullBatchPacks = 0;
    let nonAtlasStructuralFullBatchPacks = 0;
    let nonAtlasLodOnlyFullBatchPacks = 0;
    let atlasFullBatchPacks = 0;
    let incrementalPackItemVisits = 0;
    let fullPackItemVisits = 0;
    let incrementalVisitBound = 0;
    let lodBlocksSorts = 0;
    let blockCacheSize = 0;
    let blockCacheEvictions = 0;
    let skippedBatches = 0;
    let deferredBatchPacks = 0;
    let dirtyBlocks = 0;
    const packedByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
    const trisByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
    const visibleBlocksByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
    let liveBatchMeshes = 0;
    let hostLiveBatches = 0;
    for (const host of this.hosts.values()) {
      liveBatchMeshes += host.liveBatchCount;
      if (host.liveBatchCount > hostLiveBatches) hostLiveBatches = host.liveBatchCount;
      const s = host.lodPackStats();
      hostRepacks += s.hostRepacks;
      hostUploads += s.hostUploads;
      hostUploadSlots += s.hostUploadSlots;
      hostUploadRanges += s.hostUploadRanges;
      syncLedgerCalls += s.syncLedgerCalls;
      syncLedgerDirtyAllHits += s.syncLedgerDirtyAllHits;
      reconcileCalls += s.reconcileCalls;
      retireCalls += s.retireCalls;
      retireFallbackRepacks += s.retireFallbackRepacks;
      retireInPlaceVisits += s.retireInPlaceVisits;
      recomputeSignStatsCalls += s.recomputeSignStatsCalls;
      refreshMeshesCalls += s.refreshMeshesCalls;
      exitBlockRefreshCalls += s.exitBlockRefreshCalls;
      if (host.hasPendingDirty()) hostsPendingDirty += 1;
      packItemVisits += s.packItemVisits;
      hiddenRedirectVisits += s.hiddenRedirectVisits;
      lowDropped += s.lowDropped;
      lowLeaks += s.lowLeaks;
      blockBuilds += s.blockBuilds;
      blockCacheHits += s.blockCacheHits;
      removeItemVisits += s.removeItemVisits;
      compactPartsVisits += s.compactPartsVisits;
      batchPackCalls += s.batchPackCalls;
      dirtyBatchPacks += s.dirtyBatchPacks;
      incrementalBatchPacks += s.incrementalBatchPacks;
      fullBatchPacks += s.fullBatchPacks;
      nonAtlasFullBatchPacks += s.nonAtlasFullBatchPacks;
      nonAtlasStructuralFullBatchPacks += s.nonAtlasStructuralFullBatchPacks;
      nonAtlasLodOnlyFullBatchPacks += s.nonAtlasLodOnlyFullBatchPacks;
      atlasFullBatchPacks += s.atlasFullBatchPacks;
      incrementalPackItemVisits += s.incrementalPackItemVisits;
      fullPackItemVisits += s.fullPackItemVisits;
      incrementalVisitBound += s.incrementalVisitBound;
      lodBlocksSorts += s.lodBlocksSorts;
      if (host === this.hosts.values().next().value) {
        blockCacheSize = s.blockCacheSize;
        blockCacheEvictions = s.blockCacheEvictions;
      }
      skippedBatches += s.skippedBatches;
      deferredBatchPacks += s.deferredBatchPacks;
      dirtyBlocks += s.dirtyBlocks;
      for (let t = 0; t < K7_HOST_TIER_COUNT; t += 1) {
        packedByTier[t] += s.packedByTier[t] ?? 0;
        trisByTier[t] += s.trisByTier[t] ?? 0;
        visibleBlocksByTier[t] += s.visibleBlocksByTier[t] ?? 0;
      }
    }
    return {
      hostRepacks,
      hostUploads,
      hostUploadSlots,
      hostUploadRanges,
      syncLedgerCalls,
      syncLedgerDirtyAllHits,
      reconcileCalls,
      retireCalls,
      retireFallbackRepacks,
      retireInPlaceVisits,
      recomputeSignStatsCalls,
      refreshMeshesCalls,
      exitBlockRefreshCalls,
      hostsPendingDirty,
      packItemVisits,
      hiddenRedirectVisits,
      lowDropped,
      lowLeaks,
      blockBuilds,
      blockCacheHits,
      removeItemVisits,
      compactPartsVisits,
      batchPackCalls,
      dirtyBatchPacks,
      incrementalBatchPacks,
      fullBatchPacks,
      nonAtlasFullBatchPacks,
      nonAtlasStructuralFullBatchPacks,
      nonAtlasLodOnlyFullBatchPacks,
      atlasFullBatchPacks,
      incrementalPackItemVisits,
      fullPackItemVisits,
      incrementalVisitBound,
      lodBlocksSorts,
      blockCacheSize,
      blockCacheEvictions,
      skippedBatches,
      deferredBatchPacks,
      batchesTotal: this.batchesTotal,
      dirtyBlocks,
      liveBatchMeshes,
      hostLiveBatches,
      packedByTier,
      trisByTier,
      visibleBlocksByTier,
    };
  }

  blockSerialOf(key: string): number | null {
    const host = this.hostByKey.get(key);
    return host ? host.blockSerialOf(key) : null;
  }

  blockInfo(key: string): Record<string, unknown> | null {
    const host = this.hostByKey.get(key);
    if (!host) return null;
    return host.blockInfo(key);
  }

  hostRubbleResidueOf(key: string): { live: number; mounds: number; solid: number } {
    const entry = this.ledger ? resolveEntityState(this.ledger, this.seed, key) : null;
    if (entry?.collapsed === true) return { live: 0, mounds: 0, solid: 0 };
    let live = 0;
    let mounds = 0;
    let solid = 0;
    for (const host of this.hosts.values()) {
      const r = host.hostRubbleResidueForKey(key);
      live += r.live;
      mounds += r.mounds;
      solid += r.solid;
    }
    return { live, mounds, solid };
  }

  rubbleMapTexture(): THREE.Texture | null {
    const mats = this.sharedAssets?.mats as Record<string, any> | undefined;
    const map = mats?.rubble?.map;
    return (map as THREE.Texture | undefined) ?? null;
  }

  signInfo(): { retailDerived: boolean; signParts: number; signColorHex: string } {
    const cacheKey =
      this.activeKeySet.size * 1000003 +
      this.mountCalls * 1009 +
      this.unmountCalls * 101 +
      this.ledgerWriteCount * 17 +
      this.destroyedCells.size;
    if (this.signCache && this.signCacheKey === cacheKey) return this.signCache;
    let signParts = 0;
    let signColorHex = "none";
    let retailDerived = false;
    for (const host of this.hosts.values()) {
      const h = host.signInfo();
      signParts += h.signParts;
      if (h.retailDerived) retailDerived = true;
      if (signColorHex === "none" && h.signColorHex !== "none") signColorHex = h.signColorHex;
    }
    const anySpec = this.specByKey.values().next().value as WindowBlock | undefined;
    if (anySpec && (anySpec.retail || anySpec.kind.toLowerCase() === "o")) retailDerived = true;
    const result = { retailDerived, signParts, signColorHex };
    this.signCacheKey = cacheKey;
    this.signCache = result;
    return result;
  }

  perfInfo(): Record<string, unknown> {
    const st = this.stats();
    let meshes = 0;
    let instances = 0;
    let fullInstances = 0;
    let triangles = 0;
    let batches = 0;
    const byType: Record<string, any> = {};
    for (const host of this.hosts.values()) {
      const info = host.renderInfo();
      meshes += info.meshes;
      instances += info.instances;
      triangles += info.triangles;
      fullInstances += host.fullItemCount();
      batches += host.batchCount;
      for (const [k, v] of Object.entries(info.byType)) {
        const entry = byType[k];
        if (entry) {
          entry.count += v.count;
          entry.tris += v.tris;
        } else {
          byType[k] = { ...v };
        }
      }
    }
    let rubbleLive = 0;
    let clusters = 0;
    let settled = 0;
    let limit = 0;
    let intensity = this.rubbleIntensity;
    let walk = 0;
    let skip = 0;
    let depth = 0;
    let batchCapSum = 0;
    let batchCapMax = 0;
    let batchCapMaxType = "";
    let batchCountSum = 0;
    let batchMatrixFloats = 0;
    let batchColorFloats = 0;
    for (const host of this.hosts.values()) {
      const cap = host.batchCapacityStats();
      batchCapSum += cap.sum;
      batchCountSum += cap.counts;
      batchMatrixFloats += cap.matrixFloats;
      batchColorFloats += cap.colorFloats;
      if (cap.max > batchCapMax) {
        batchCapMax = cap.max;
        batchCapMaxType = cap.maxType;
      }
      rubbleLive += host.debrisCount();
      const rb = (host as unknown as { fx?: any }).fx?.rubble;
      if (rb) {
        clusters += rb.clusters?.length ?? 0;
        settled += rb.stats?.().settled ?? 0;
        limit += rb.liveLimit ?? 0;
        intensity = rb.intensity ?? intensity;
      }
      walk += host.fxDisposeStats.walked;
      skip += host.fxDisposeStats.skipped;
      if (host.fxDisposeStats.maxDepth > depth) depth = host.fxDisposeStats.maxDepth;
    }
    return {
      ...st,
      residentBlocks: this.activeKeySet.size,
      deferredBlocks: 0,
      windowKey: "",
      windowRebuilds: this.buildCount,
      batches,
      batchItems: fullInstances,
      k7Meshes: meshes,
      mergedBatchesBefore: batches,
      mergedBatchesAfter: batches,
      buildBreakdown: { cityMs: 0, deferredMs: 0, activeMs: 0, meshMs: 0, fxMs: 0, resetMs: 0, artMs: 0 },
      syncStats: {
        count: 0,
        releaseMs: 0,
        releaseMaxMs: 0,
        compactMs: 0,
        compactMaxMs: 0,
        activateMs: 0,
        activateMaxMs: 0,
        syncMs: 0,
        syncMaxMs: 0,
        mergeMs: 0,
        mergeMaxMs: 0,
        ensureMs: 0,
        ensureMaxMs: 0,
      },
      cityPartsLength: 0,
      cityTotal: 0,
      cityTotalFinite: true,
      fxDispose: { walked: walk, skipped: skip, maxDepth: depth },
      triangles,
      byType,
      frustumCulledAllFalse: false,
      destructible: {
        meshes,
        visibleMeshes: meshes,
        instances,
        fullInstances,
      },
      rubble: { live: rubbleLive, clusters, settled, limit, intensity },
      batchCapacity: {
        sum: batchCapSum,
        max: batchCapMax,
        maxType: batchCapMaxType,
        meshCount: batchCountSum,
        matrixFloats: batchMatrixFloats,
        colorFloats: batchColorFloats,
      },
      hosts: this.hostSummaries(),
      activeK7Keys: this.activeKeyList(),
      mountCalls: this.mountCalls,
      unmountCalls: this.unmountCalls,
      lod: this.lodStats(),
    };
  }

  dispose(): void {
    for (const host of [...this.hosts.values()]) {
      this.retiredHostWrites += host.ledgerWrites;
      host.dispose();
    }
    this.hosts.clear();
    this.hostByKey.clear();
    this.activeKeySet.clear();
    this.pendingSelOps.clear();
    this.pendingLanding.clear();
    this.desiredHostedKeys.clear();
    this.deferredHostCapKeys.clear();
    this.specByKey.clear();
    clearGlobalK7BlockCache();
    disposeGenSharedAssets(this.sharedAssets);
    this.sharedAssets = null;
  }
}
