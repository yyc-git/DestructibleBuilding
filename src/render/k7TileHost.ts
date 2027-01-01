/** arch v2 C：K7 1024m 世界 tile 宿主（32×32 本地槽位；每 host 独立 vendor city/fx/rubble/batch mesh）。
 *  host 原点固定（tile 首格世界格心 - FULL_GRID_ORIGIN），不随相机重定心；释放前由调用方先 syncLedger，账本不丢。 */
import * as THREE from "three";
import {
  FULL_GRID_ORIGIN,
  GLOBAL_COLS,
  type District,
  type WindowBlock,
} from "../core/layout";
import { l3TileOriginOf, l3TileSlotOf } from "../core/l3Window";
import { applyK7Progress, resolveEntityState, type DestroyLedger, type EntityDamage } from "../core/destroyLedger";
import {
  hashString32,
  ODD_BRICK_KIND,
  RUBBLE_COLOR_BY_KIND,
  RUBBLE_KIND_BY_PART,
  rubbleEntrySig,
  rubbleKindOfPart,
  rubblePieceCount,
  type LedgerRubbleEntry,
} from "../core/rubbleRuin";
import { lodExtIdOf } from "../core/lodPlan";
import { parseEntityKey } from "../core/worldData";
import { HP_BUILDING, HP_BUILDING_BIG } from "../core/v2Destruction";
import {
  makeK7Block,
  cityGridFor,
  damageStats,
  hasReplayableProgress,
  k7BlockDone,
  k7BlockProgressSnapshot,
  replayBlockProgress,
  stubBlock,
  FLOOR_HEIGHT,
} from "../core/k7Destroy";
import {
  applyWorldFields,
  createGenCity,
  createGenFx,
  kindForSpec,
  runGenBuilding,
  type GenSharedAssets,
} from "../core/genBlock";
import {
  ATLAS_TYPES,
  K7_HOST_TIER_COUNT,
  ZERO_PACK_MATRIX,
  collectDeadItems,

  collectDeadItemsCached,
  deadSigOfIds,
  deadSigOfSortedIds,
  k7LodKeepLevelOf,
  packBatchMesh,
  packItemIdOf,
  trianglesPerInstanceOf,
  type K7LodView,
  type K7PackResult,
} from "./k7Build";
import { mergeK7Batches } from "./k7BatchMerge";
import {
  beginCompactReleasedParts,
  stepCompactReleasedParts,
  type CompactReleasedPartsJob,
  isPristineBlock,
  walkFxGraph,
} from "./k7Active";
import {
  DEFAULT_RUBBLE_INTENSITY,
  DEFAULT_RUBBLE_LIMIT,
  normalizeRubbleIntensity,
  normalizeRubbleLimit,
} from "../core/rubbleLimit";

const SHELL_PART_KINDS = new Set(["wall", "slab"]);
const K7_BLOCK_CACHE_CAP_DEFAULT = 1024;
let K7_BLOCK_CACHE_CAP = K7_BLOCK_CACHE_CAP_DEFAULT;
const K7_FLUSH_TYPES_PER_FRAME = 4;
const K7_FLUSH_TIME_MS = 2;
const K7_COMPACT_TIME_MS = 2;
const K7_COMPACT_MIN_TOMBSTONES = 64;
const K7_COMPACT_MIN_RATIO = 10;
let BLOCK_SERIAL = 0;
const APPLIED_REV_DEFAULT = 0;
/** 只读账本写入分解（进程级累计，探针 A3 用于确定性归因）：
 *  final = done=true 的终态写（每个 collapsed key 恰好一次 = collapsedCount），
 *  progress = 非终态进度写（随同步帧节奏变化）。 */
export const ledgerWriteBreakdown = { final: 0, progress: 0 };

interface CachedPristineBlock {
  block: any;
  spec: WindowBlock;
  specSig: string;
}
const GLOBAL_BLOCK_CACHE = new Map<string, CachedPristineBlock>();
let GLOBAL_BLOCK_CACHE_EVICTIONS = 0;

function blockCacheKeyOf(key: string, specSig: string): string {
  return `${key}|${specSig}`;
}
export function globalBlockCacheSize(): number {
  return GLOBAL_BLOCK_CACHE.size;
}
export function globalBlockCacheEvictions(): number {
  return GLOBAL_BLOCK_CACHE_EVICTIONS;
}
export function clearGlobalK7BlockCache(): void {
  GLOBAL_BLOCK_CACHE.clear();
  GLOBAL_BLOCK_CACHE_EVICTIONS = 0;
}
export function setK7BlockCacheCapForTest(cap: number): void {
  K7_BLOCK_CACHE_CAP = Math.max(1, Math.floor(cap));
}
export function getK7BlockCacheCap(): number {
  return K7_BLOCK_CACHE_CAP;
}
function purgeGlobalBlockCacheByKey(predicate: (blockKey: string) => boolean): void {
  for (const cacheKey of [...GLOBAL_BLOCK_CACHE.keys()]) {
    const sep = cacheKey.indexOf("|");
    const blockKey = sep >= 0 ? cacheKey.slice(0, sep) : cacheKey;
    if (predicate(blockKey)) GLOBAL_BLOCK_CACHE.delete(cacheKey);
  }
}
export { rubbleEntrySig, rubblePieceCount, type LedgerRubbleEntry } from "../core/rubbleRuin";

function dropTexture(tex: any): void {
  if (!tex || !tex.isTexture) return;
  tex.dispose?.();
  if ("needsUpdate" in tex) tex.needsUpdate = true;
}

function disposeMaterial(mat: any, seen: Set<unknown>): void {
  if (!mat || seen.has(mat)) return;
  seen.add(mat);
  for (const value of Object.values<any>(mat)) {
    if (value && value.isTexture) dropTexture(value);
    else if (Array.isArray(value)) {
      for (const v of value) if (v && v.isTexture) dropTexture(v);
    }
  }
  if (mat.uniforms) {
    for (const uniform of Object.values<any>(mat.uniforms)) {
      const value = uniform?.value;
      if (value && value.isTexture) dropTexture(value);
    }
  }
  mat.dispose?.();
}

function disposeObjectTree(root: unknown, protectedMats?: Set<unknown> | null): void {
  const seenMat = new Set<unknown>();
  const visit = (obj: any): void => {
    if (!obj) return;
    if (obj.material) {
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) if (!protectedMats?.has(m)) disposeMaterial(m, seenMat);
      } else if (!protectedMats?.has(obj.material)) disposeMaterial(obj.material, seenMat);
    }
    if (obj.isMesh || obj.isInstancedMesh || obj.isSprite) {
      obj.instanceMatrix?.dispose?.();
      obj.instanceColor?.dispose?.();
      obj.dispose?.();
      obj.geometry?.dispose?.();
    }
    for (const child of obj.children ?? []) visit(child);
  };
  visit(root);
}

const FX_WALK_MAX_DEPTH = 12;
const FX_WALK_BUDGET = 50000;

export interface HostFxDisposeStats {
  walked: number;
  skipped: number;
  maxDepth: number;
}

function disposeFxHost(fxHost: THREE.Group | null, fx: any): HostFxDisposeStats {
  const emptyStats: HostFxDisposeStats = { walked: 0, skipped: 0, maxDepth: 0 };
  if (!fxHost) {
    if (fx) {
      try {
        fx.clear?.();
      } catch {
        /* best effort */
      }
    }
    return emptyStats;
  }
  const seenMat = new Set<unknown>();
  const seenGeo = new Set<unknown>();
  fxHost.traverse((obj: any) => {
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) disposeMaterial(m, seenMat);
    }
    if (obj.geometry && !seenGeo.has(obj.geometry)) {
      seenGeo.add(obj.geometry);
      obj.geometry.dispose?.();
    }
    if (obj.isInstancedMesh) {
      obj.instanceMatrix?.dispose?.();
      obj.instanceColor?.dispose?.();
      obj.dispose?.();
    } else if (obj.isMesh || obj.isSprite) {
      obj.dispose?.();
    }
  });
  if (fx?.rubble?.siteMat) disposeMaterial(fx.rubble.siteMat, seenMat);
  if (fx) {
    try {
      fx.clear?.();
    } catch {
      /* best effort */
    }
  }
  const stats = walkFxGraph(fx, { maxDepth: FX_WALK_MAX_DEPTH, budget: FX_WALK_BUDGET }, (v) => {
    if (v.isTexture) {
      dropTexture(v);
      return;
    }
    if (v.isMaterial) {
      disposeMaterial(v, new Set());
      return;
    }
    if (v.isBufferGeometry) {
      v.dispose?.();
      return;
    }
    if (v.isObject3D) {
      if (v.material) {
        const mats = Array.isArray(v.material) ? v.material : [v.material];
        for (const m of mats) disposeMaterial(m, seenMat);
      }
      if (v.geometry) v.geometry.dispose?.();
      if (v.isInstancedMesh) {
        v.instanceMatrix?.dispose?.();
        v.instanceColor?.dispose?.();
        v.dispose?.();
      }
    }
  });
  if (fx?.rubble?.siteMat) disposeMaterial(fx.rubble.siteMat, seenMat);
  fxHost.removeFromParent?.();
  return stats;
}

export interface HostBlockStats {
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
  incrementalBatchPacks?: number;
  incrementalPacksOnSkipFrame?: number;
  priorityTypesMax?: number;
  priorityDeferSkip?: number;
  priorityDeferBudget?: number;
  priorityPacked?: number;
  fullBatchPacks?: number;
  nonAtlasFullBatchPacks?: number;
  nonAtlasStructuralFullBatchPacks?: number;
  nonAtlasLodOnlyFullBatchPacks?: number;
  atlasFullBatchPacks?: number;
  incrementalPackItemVisits?: number;
  fullPackItemVisits?: number;
  incrementalVisitBound?: number;
  lodBlocksSorts?: number;
}

export interface K7HostSummary {
  tx: number;
  tz: number;
  originX: number;
  originZ: number;
  activeBlocks: number;
  rubbleLive: number;
  rubbleLimit: number;
  triangles: number;
  instances: number;
  packedItems: number;
  fullItems: number;
  packedByTier: number[];
  trisByTier: number[];
  rubbleReady: boolean;
  cityTickMs: number;
  fxTickMs: number;
  syncTickMs: number;
  reconcileMs: number;
}

const EMPTY_STATS: HostBlockStats = {
  k7Blocks: 0,
  k7BuildingBlocks: 0,
  k7AliveBlocks: 0,
  k7NonBuildingBlocks: 0,
  partsTotal: 0,
  partsDead: 0,
  pending: 0,
  collapsed: 0,
  destroyedCells: 0,
  failedBlocks: 0,
  failedZeroBlocks: 0,
  aliveLoadBearing: 0,
};

export class K7TileHost {
  readonly tx: number;
  readonly tz: number;
  readonly originX: number;
  readonly originZ: number;
  readonly seed: number;
  readonly district: District;
  ledger: DestroyLedger | null;
  readonly scene: THREE.Scene;

  readonly activeKeys = new Set<string>();
  readonly destroyedCells = new Set<string>();
  readonly blockByKey = new Map<string, any>();
  readonly specByKey = new Map<string, WindowBlock>();
  readonly blockKeys = new Map<object, string>();
  readonly ruinedKeys = new Set<string>();

  private group: THREE.Group | null = null;
  private city: any = null;
  private fx: any = null;
  private fxHost: THREE.Group | null = null;
  private meshes: any[] = [];
  private batchMeshes = new Map<string, any>();
  private slotRevApplied = new Map<string, number>();
  private ownedGeometries = new Set<unknown>();
  private genTextures: any = null;
  private sharedAssets: GenSharedAssets | null = null;
  private lodView: K7LodView | null = null;
  private lodBlocks: any[] = [];
  private packItemVisits = 0;
  private hiddenRedirectVisits = 0;
  private lowDropped = 0;
  private lowLeaks = 0;
  private hostRepacks = 0;
  private hostUploads = 0;
  private hostUploadSlots = 0;
  private hostUploadRanges = 0;
  private syncLedgerCalls = 0;
  private syncLedgerDirtyAllHits = 0;
  private reconcileCalls = 0;
  private retireCalls = 0;
  private retireFallbackRepacks = 0;
  private retireInPlaceVisits = 0;
  private recomputeSignStatsCalls = 0;
  private refreshMeshesCalls = 0;
  // 口径：exitBlock(key) 调用次数（city 存在时进入即计数，含 block 不存在的早退路径；defer 与否不影响）
  private exitBlockRefreshCalls = 0;
  private blockBuilds = 0;
  private blockCacheHits = 0;
  private removeItemVisits = 0;
  private compactPartsVisits = 0;
  private batchPackCalls = 0;
  private dirtyBatchPacks = 0;
  private skippedBatches = 0;
  private deferredBatchPacks = 0;
  private dirtyBlocks = 0;
  liveBatchCount = 0;
  private dirtyBlockKeys = new Set<string>();
  private dirtyBatchTypes = new Set<string>();
  private dirtyBatchOrder: string[] = [];
  private fullDirtyTypes = new Set<string>();
  private appendDirtyTypes = new Set<string>();
  private inPlaceRemovedTypes = new Set<string>();
  private lodBlocksDirty = true;
  private incrementalBatchPacks = 0;
  private incrementalPacksOnSkipFrame = 0;
  private priorityTypesMax = 0;
  private priorityDeferSkip = 0;
  private priorityDeferBudget = 0;
  private priorityPacked = 0;
  private fullBatchPacks = 0;
  private nonAtlasFullBatchPacks = 0;
  private nonAtlasStructuralFullBatchPacks = 0;
  private nonAtlasLodOnlyFullBatchPacks = 0;
  private atlasFullBatchPacks = 0;
  private incrementalPackItemVisits = 0;
  private fullPackItemVisits = 0;
  private incrementalVisitBound = 0;
  private lodBlocksSorts = 0;
  private dirtyAll = false;
  private packedByTierTotal: number[] = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
  private trisByTierTotal: number[] = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
  private visibleBlocksByTier: number[] = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
  private progressSig = new Map<string, string>();
  private packedItems = 0;
  private fullItemsCount = 0;
  private summaryTriangles = 0;
  private summaryInstances = 0;
  private needsRefresh = false;
  private pendingRemovedBlocks: any[] = [];
  private pendingFlushRemoved = new Set<any>();
  private pendingFlushTypes = new Set<string>();
  private tombstoneCount = 0;
  private compactJob: CompactReleasedPartsJob | null = null;
  private compactRequested = false;
  private compactJobRetireCalls = -1;
  private damageStatsCache = new WeakMap<
    object,
    {
      ver: number;
      gen: number | undefined;
      failed: unknown;
      parts: unknown;
      len: number;
      total: number;
      dead: number;
      aliveLoadBearing: number;
    }
  >();
  private ledgerDirtyKeys = new Set<string>();
  private ledgerDirtyAll = false;
  private ledgerKeysVisited = 0;
  private signPartTotal = 0;
  private signColorHexValue = "none";
  private signColorKey: string | null = null;
  private packTimeCap = false;
  idleFrames = 0;
  private rubbleReady = false;
  private rubblePendingAll = false;
  private rubbleReplayKeys = new Set<string>();
  private pendingRubbleKeys = new Set<string>();
  private playedRubbleSig = new Map<string, string>();
  private rubbleLimit = DEFAULT_RUBBLE_LIMIT;
  private rubbleIntensity = DEFAULT_RUBBLE_INTENSITY;
  private writes = 0;
  private cityTickMs = 0;
  private fxTickMs = 0;
  private syncTickMs = 0;
  private reconcileMs = 0;
  private ledgerDirty = false;
  fxDisposeStats: HostFxDisposeStats = { walked: 0, skipped: 0, maxDepth: 0 };

  constructor(
    scene: THREE.Scene,
    seed: number,
    tx: number,
    tz: number,
    district: District,
    ledger: DestroyLedger | null,
    sharedAssets: GenSharedAssets | null = null,
  ) {
    this.scene = scene;
    this.seed = seed;
    this.tx = tx;
    this.tz = tz;
    this.district = district;
    this.ledger = ledger;
    this.sharedAssets = sharedAssets;
    const origin = l3TileOriginOf(tx, tz);
    this.originX = origin.x;
    this.originZ = origin.z;
    const group = new THREE.Group();
    group.name = `k7-tile-${tx},${tz}`;
    group.position.set(origin.x, 0, origin.z);
    scene.add(group);
    this.group = group;
    const city = this.createCity(district, district === "neon");
    this.city = city;
    city.blocks = cityGridFor([], GLOBAL_COLS, FULL_GRID_ORIGIN);
    city.reset();
  }

  async collectWarmupMaterials(): Promise<THREE.Material[]> {
    this.ensureFx();
    const fx = this.fx;
    if (fx?.ready) {
      try {
        await fx.ready;
      } catch {
        // ready already swallows load errors; keep warmup best-effort
      }
    }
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
    const fxGroup = fx?.group as THREE.Group | undefined;
    const childrenBefore = fxGroup ? fxGroup.children.length : -1;
    const spritesBefore = Array.isArray(fx?.sprites) ? fx.sprites.length : -1;
    if (fx && typeof fx.cloud === "function") {
      try {
        fx.cloud(new THREE.Vector3(0, -1000, 0), 0.01);
      } catch {
        // best-effort warmup of lazily created fx materials
      }
    }
    for (const mat of Object.values<any>(this.city?.mats ?? {})) add(mat);
    if (this.city?.edges?.material) add(this.city.edges.material);
    this.group?.traverse((obj: any) => {
      if (obj?.material) add(obj.material);
    });
    if (fxGroup && childrenBefore >= 0) {
      while (fxGroup.children.length > childrenBefore) {
        fxGroup.remove(fxGroup.children[fxGroup.children.length - 1]);
      }
    }
    if (Array.isArray(fx?.sprites) && spritesBefore >= 0) fx.sprites.length = spritesBefore;
    return mats;
  }

  private ensureFx(): void {
    if (this.fx || !this.city || !this.group) return;
    const fxHost = new THREE.Group();
    fxHost.name = "fx-host";
    this.group.add(fxHost);
    this.fxHost = fxHost;
    this.fx = createGenFx(fxHost, this.city);
    this.fx.rubble.liveLimit = this.rubbleLimit;
    this.fx.rubble.intensity = this.rubbleIntensity;
    this.city.fx = this.fx;
    this.rubbleReady = false;
  }

  get activeCount(): number {
    return this.activeKeys.size;
  }

  get root(): THREE.Object3D | null {
    return this.group;
  }

  setSceneActive(active: boolean): void {
    const g = this.group;
    if (!g) return;
    if (active) {
      if (!g.parent) this.scene.add(g);
    } else if (g.parent) {
      this.scene.remove(g);
    }
  }

  get meshCount(): number {
    return this.meshes.length;
  }

  fullItemCount(): number {
    let n = 0;
    for (const batch of Object.values<any>(this.city?.batches ?? {})) n += batch?.items?.length ?? 0;
    return n;
  }

  get batchCount(): number {
    return this.city ? Object.keys(this.city.batches ?? {}).length : 0;
  }

  activeTriangles(): number {
    return this.renderInfo().triangles;
  }

  get ledgerWrites(): number {
    return this.writes;
  }

  get ledgerKeysVisitedTotal(): number {
    return this.ledgerKeysVisited;
  }

  get dirtyBatchPackTotal(): number {
    return this.dirtyBatchPacks;
  }

  private createCity(district: District, ensureNeon: boolean): any {
    void ensureNeon;
    const shared = this.sharedAssets ?? undefined;
    const { city, textures } = createGenCity(this.group, district, shared ? { shared } : {});
    this.genTextures = shared ? null : textures;
    return city;
  }

  private addBlock(spec: WindowBlock, key: string): any {
    this.blockBuilds += 1;
    const block = makeK7Block({
      x: spec.localX,
      z: spec.localZ,
      floors: spec.floors,
      kind: kindForSpec(spec),
      retail: spec.retail,
      traditional: spec.traditional,
      style: spec.style,
      variant: spec.variant,
      design: spec.design,
    });
    applyWorldFields(block, spec);
    runGenBuilding(this.city, spec, block);
    block.shell = block.parts.filter((p: any) => SHELL_PART_KINDS.has(p.kind ?? "")).length;
    const parsed = parseEntityKey(key);
    const lodId = parsed ? lodExtIdOf(parsed.worldCol, parsed.worldRow) : 0;
    const blockAny = block as any;
    blockAny.__k7LodId = lodId;
    blockAny.__k7Serial = ++BLOCK_SERIAL;
    blockAny.__k7Key = key;
    const batchItems: Record<string, any[]> = {};
    for (const part of block.parts ?? []) {
      const p = part as { kind?: string; id?: number; x?: number; y?: number; z?: number; items?: any[] };
      for (const item of p.items ?? []) {
        const itemType = item.b?.type;
        item.__k7Block = key;
        item.__k7PartKind = p.kind;
        item.__k7PartIndex = p.id;
        item.__k7Type = itemType;
        item.__k7LodLevel = k7LodKeepLevelOf(p, block, itemType, item);
        item.__k7LodId = lodId;
        const itemTypeKey = String(itemType ?? "");
        if (itemTypeKey.length > 0) {
          const list = batchItems[itemTypeKey];
          if (list) list.push(item);
          else batchItems[itemTypeKey] = [item];
        }
      }
    }
    blockAny.__k7BatchItems = batchItems;
    const batchLodItems: Record<string, any[][]> = {};
    const batchLodDropped: Record<string, number[]> = {};
    for (const [type, list] of Object.entries(batchItems)) {
      const levels: any[][] = [[], [], [], [], []];
      const dropped: number[] = [0, 0, 0, 0, 0];
      for (const it of list) {
        const lv = it.__k7LodLevel as number;
        for (let t = 1; t < K7_HOST_TIER_COUNT; t += 1) {
          if (lv >= t) levels[t].push(it);
          else dropped[t] += 1;
        }
      }
      batchLodItems[type] = levels;
      batchLodDropped[type] = dropped;
    }
    blockAny.__k7BatchLodItems = batchLodItems;
    blockAny.__k7BatchLodDropped = batchLodDropped;
    this.markBlockBatchAppendDirty(block);
    return block;
  }

  private enqueueDirtyBatchType(type: string, full = true): void {
    const appendDirtyTypes = (this.appendDirtyTypes ??= new Set<string>());
    if (full) {
      appendDirtyTypes.delete(type);
      this.fullDirtyTypes.add(type);
    }
    if (this.dirtyBatchTypes.has(type)) return;
    this.dirtyBatchTypes.add(type);
    this.dirtyBatchOrder.push(type);
  }

  private markBlockBatchAppendDirty(block: any): void {
    const bi = block?.__k7BatchItems;
    if (!bi) return;
    const appendDirtyTypes = (this.appendDirtyTypes ??= new Set<string>());
    for (const type of Object.keys(bi)) {
      if (!bi[type]?.length) continue;
      appendDirtyTypes.add(type);
      this.enqueueDirtyBatchType(type, false);
    }
  }

  private markBlockBatchDirty(block: any, types?: Iterable<string>): void {
    const bi = block?.__k7BatchItems;
    if (!bi) return;
    if (types) {
      for (const type of types) {
        if (bi[type]?.length) this.enqueueDirtyBatchType(type);
      }
      return;
    }
    for (const type of Object.keys(bi)) {
      if (bi[type]?.length) this.enqueueDirtyBatchType(type);
    }
  }

  private createRuinBlock(key: string, spec: WindowBlock, entry: EntityDamage | null): any {
    const block = this.addBlock(spec, key);
    if (entry) {
      const replayed = replayBlockProgress(block, { ...entry, pendingFloors: [] });
      if (replayed > 0) this.bumpDeadVer();
      if (entry.collapsed === true) {
        if (block.failed !== 0) block.failed = 0;
        for (const part of block.parts ?? []) if (part) part.dead = true;
        block.__k7DeadGen = (block.__k7DeadGen ?? 0) + 1;
        this.bumpDeadVer();
      }
    }
    this.destroyedCells.add(key);
    this.ruinedKeys.add(key);
    this.ledgerDirtyKeys.add(key);
    if (entry?.collapsed === true) this.removeRubbleForKey(key);
    this.registerBlock(key, spec, block);
    return block;
  }

  private buildRuinBlock(spec: WindowBlock, key: string, entry: EntityDamage | null): any {
    const block = this.createRuinBlock(key, spec, entry);
    this.syncLedger();
    const fresh = this.ledger ? resolveEntityState(this.ledger, this.seed, key) : entry;
    this.armRubbleReplay(key, fresh);
    return block;
  }

  private computeBlockSignInfo(block: any): { count: number; color: string } {
    let count = 0;
    let color = "none";
    for (const part of block?.parts ?? []) {
      if (!part || part.dead) continue;
      // branch-justification: ①牌匾识别沿用既有 signInfo 口径（块数据只带 part.kind 枚举，无能力标志字段）②配置化要改上游 genBlock 数据契约，超出本轮边界
      if (part.kind !== "sign") continue;
      count += 1;
      if (color === "none") {
        for (const item of part.items ?? []) {
          if (!item || item.b?.type !== "trim") continue;
          try {
            const hex = item.c.getHex();
            color = `0x${hex.toString(16).padStart(6, "0")}`;
          } catch {
            /* best effort */
          }
          break;
        }
      }
    }
    return { count, color };
  }

  private signColorFromCityParts(): { color: string; key: string | null } {
    let color = "none";
    let key: string | null = null;
    for (const part of (this.city?.parts ?? []) as Array<{ kind?: string; dead?: boolean; items?: any[]; b?: any }>) {
      // branch-justification: ①牌匾识别沿用既有 signInfo 口径（city.parts 只带 kind 枚举，无能力标志字段）②配置化要改上游 gen 数据契约，超出本轮边界
      if (!part || part.dead || part.kind !== "sign") continue;
      for (const item of part.items ?? []) {
        if (!item || item.b?.type !== "trim") continue;
        try {
          const hex = item.c.getHex();
          color = `0x${hex.toString(16).padStart(6, "0")}`;
        } catch {
          /* best effort */
        }
        break;
      }
      if (color !== "none") {
        const blockKey = part.b ? this.blockKeys.get(part.b) : undefined;
        if (blockKey) key = blockKey;
        break;
      }
    }
    return { color, key };
  }

  private updateSignStatsFor(keys: Iterable<string>): void {
    this.recomputeSignStatsCalls += 1;
    let refreshColor = false;
    for (const key of keys) {
      const block = this.blockByKey.get(key);
      if (!block) continue;
      const prev = typeof block.__k7SignCount === "number" ? (block.__k7SignCount as number) : 0;
      const info = this.computeBlockSignInfo(block);
      this.signPartTotal += info.count - prev;
      block.__k7SignCount = info.count;
      block.__k7SignColor = info.color;
      if (this.signColorKey === key) refreshColor = true;
      if (this.signColorKey === null && info.color !== "none") refreshColor = true;
    }
    if (this.signPartTotal < 0) this.signPartTotal = 0;
    if (refreshColor) {
      const found = this.signColorFromCityParts();
      this.signColorHexValue = found.color;
      this.signColorKey = found.color === "none" ? null : found.key;
    }
  }

  private registerBlock(key: string, spec: WindowBlock, block: any): void {
    this.blockKeys.set(block, key);
    this.blockByKey.set(key, block);
    this.specByKey.set(key, spec);
    this.activeKeys.add(key);
    this.lodBlocksDirty = true;
    const idx = spec.localO * GLOBAL_COLS + spec.localS;
    this.city.blocks[idx] = block;
    const sign = this.computeBlockSignInfo(block);
    block.__k7SignCount = sign.count;
    block.__k7SignColor = sign.color;
    this.signPartTotal += sign.count;
    if (sign.color !== "none" && this.signColorHexValue === "none") {
      this.signColorHexValue = sign.color;
      this.signColorKey = key;
    }
  }

  private blockSpecSig(spec: WindowBlock): string {
    return `${this.seed},${spec.localO},${spec.localS},${spec.localX},${spec.localZ},${spec.floors},${spec.kind},${spec.district},${spec.retail ? 1 : 0},${spec.traditional ? 1 : 0},${spec.style},${spec.variant},${spec.design},${spec.partitions},${spec.furniture},${spec.big === true ? 1 : 0},${spec.channel ?? ""},${spec.back === true ? 1 : 0},${spec.brand ?? ""},${spec.address ?? ""}`;
  }

  private isCacheableBlock(block: any, key: string): boolean {
    if (!block) return false;
    if ((block.lost ?? 0) > 0) return false;
    if (this.destroyedCells.has(key) || this.ruinedKeys.has(key)) return false;
    if (!isPristineBlock(block)) return false;
    const raw = this.ledger ? this.ledger.entries.get(key) : undefined;
    if (raw?.collapsed === true || hasReplayableProgress(raw)) return false;
    for (const part of block.parts ?? []) {
      if (!part) continue;
      if (part.dead) return false;
      if (typeof part.f === "number" && part.f !== 0 && !Number.isInteger(part.f)) return false;
    }
    return true;
  }

  private cacheBlock(key: string, block: any, spec: WindowBlock): void {
    const specSig = this.blockSpecSig(spec);
    const cacheKey = blockCacheKeyOf(key, specSig);
    if (!GLOBAL_BLOCK_CACHE.has(cacheKey) && GLOBAL_BLOCK_CACHE.size >= K7_BLOCK_CACHE_CAP) {
      const oldest = GLOBAL_BLOCK_CACHE.keys().next();
      if (!oldest.done) {
        GLOBAL_BLOCK_CACHE.delete(oldest.value);
        GLOBAL_BLOCK_CACHE_EVICTIONS += 1;
      }
    }
    GLOBAL_BLOCK_CACHE.delete(cacheKey);
    GLOBAL_BLOCK_CACHE.set(cacheKey, { block, spec, specSig });
  }

  private cacheTake(key: string, spec: WindowBlock): CachedPristineBlock | null {
    const cacheKey = blockCacheKeyOf(key, this.blockSpecSig(spec));
    const cached = GLOBAL_BLOCK_CACHE.get(cacheKey);
    if (!cached) return null;
    GLOBAL_BLOCK_CACHE.delete(cacheKey);
    return cached;
  }

  private discardCachedBlock(key: string, spec: WindowBlock): void {
    GLOBAL_BLOCK_CACHE.delete(blockCacheKeyOf(key, this.blockSpecSig(spec)));
  }

  private restoreCachedBlock(cached: CachedPristineBlock, key: string, spec: WindowBlock): void {
    {
      const g: any = {};
      const d = g.__k7Gate820 && typeof g.__k7Gate820 === "object" ? g.__k7Gate820 : (g.__k7Gate820 = {});
      d.restoreCalls = (d.restoreCalls ?? 0) + 1;
    }
    const block = cached.block;
    if (!this.city) return;
    for (let i = this.pendingRemovedBlocks.length - 1; i >= 0; i -= 1) {
      if (this.pendingRemovedBlocks[i] === block) this.pendingRemovedBlocks.splice(i, 1);
    }
    if (!Array.isArray(this.city.parts)) this.city.parts = [];
    const parts = (block.parts ?? []) as any[];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (!part) continue;
      const id = this.city.parts.length;
      part.id = id;
      this.city.parts[id] = part;
      for (const item of part.items ?? []) {
        if (item) item.__k7PartIndex = id;
      }
    }
    const batchItems = block.__k7BatchItems as Record<string, any[]> | undefined;
    if (batchItems) {
      if (!this.city.batches) this.city.batches = {};
      const hasPendingFlush = this.pendingFlushRemoved.size > 0;
      for (const type of Object.keys(batchItems)) {
        const list = batchItems[type];
        if (!list || list.length === 0) continue;
        let batch = this.city.batches[type];
        if (!batch) {
          batch = { type, local: false, items: [] };
          this.city.batches[type] = batch;
        }
        if (!Array.isArray(batch.items)) batch.items = [];
        let cancelled = 0;
        if (hasPendingFlush) {
          for (let i = 0; i < list.length; i += 1) {
            if (this.pendingFlushRemoved.delete(list[i])) cancelled += 1;
          }
        }
        if (cancelled === 0 || (cancelled === list.length && list[0]?.b === batch && batch.items.length > 0)) {
          if (cancelled === 0) {
            for (let i = 0; i < list.length; i += 1) {
              const item = list[i];
              item.b = batch;
              item.i = batch.items.length;
              batch.items.push(item);
            }
          }
        } else {
          const restored = new Set(list);
          let write = 0;
          for (let i = 0; i < batch.items.length; i += 1) {
            const existing = batch.items[i];
            if (restored.has(existing)) continue;
            batch.items[write] = existing;
            write += 1;
          }
          batch.items.length = write;
          for (let i = 0; i < list.length; i += 1) {
            const item = list[i];
            item.b = batch;
            item.i = batch.items.length;
            batch.items.push(item);
          }
        }
        batch.__slotRev = (batch.__slotRev ?? 0) + 1;
        if (batch.__packRev === undefined) batch.__packRev = APPLIED_REV_DEFAULT;
      }
    }
    this.registerBlock(key, spec, block);
    this.markBlockBatchDirty(block);
  }

  enterBlock(key: string, spec: WindowBlock, defer = false): void {
    if (!this.city || this.activeKeys.has(key)) return;
    const rawEntry = this.ledger ? this.ledger.entries.get(key) : undefined;
    const entry = this.ledger ? resolveEntityState(this.ledger, this.seed, key) : null;
    let damageEntered = false;
    if (entry?.collapsed === true) {
      this.discardCachedBlock(key, spec);
      this.buildRuinBlock(spec, key, entry);
      damageEntered = true;
    } else if (
      !hasReplayableProgress(rawEntry) &&
      !this.destroyedCells.has(key) &&
      !this.ruinedKeys.has(key)
    ) {
      const cached = this.cacheTake(key, spec);
      if (cached) {
        this.blockCacheHits += 1;
        this.restoreCachedBlock(cached, key, spec);
        this.armRubbleReplay(key, entry);
      } else {
        const block = this.addBlock(spec, key);
        this.registerBlock(key, spec, block);
        this.armRubbleReplay(key, entry);
      }
    } else {
      this.discardCachedBlock(key, spec);
      const block = this.addBlock(spec, key);
      // pristine 无可回放进度（resolveEntityState 的 failed:0 是默认值，不得回放为 done）
      if (hasReplayableProgress(rawEntry)) {
        const replayed = replayBlockProgress(block, rawEntry);
        if (replayed > 0) this.bumpDeadVer();
      }
      this.registerBlock(key, spec, block);
      this.armRubbleReplay(key, entry);
      this.ledgerDirtyKeys.add(key);
      damageEntered = true;
    }
    if (damageEntered) this.ledgerDirty = true;
    this.packTimeCap = true;
    if (defer) {
      this.needsRefresh = true;
    } else {
      this.finishBatch();
    }
  }

  private appliedSlotRevOf(type: string, batch: any): number {
    const seen = this.slotRevApplied.get(type);
    if (seen !== undefined) return seen;
    return (batch?.__packRev ?? 0) >>> 0;
  }

  private slotRevDirtyTypes(out?: string[]): boolean {
    const batches = this.city?.batches;
    if (!batches) return false;
    let any = false;
    for (const type of Object.keys(batches)) {
      const batch = batches[type];
      if (!batch) continue;
      if (((batch.__slotRev ?? 0) >>> 0) !== this.appliedSlotRevOf(type, batch)) {
        if (out) out.push(type);
        any = true;
      }
    }
    return any;
  }

  private enqueueSlotRevDirty(): boolean {
    const batches = this.city?.batches;
    const types: string[] = [];
    if (!this.slotRevDirtyTypes(types)) return false;
    const g: any = {};
    const d = g.__k7Gate820 && typeof g.__k7Gate820 === "object" ? g.__k7Gate820 : (g.__k7Gate820 = {});
    d.slotRevEnq = (d.slotRevEnq ?? 0) + types.length;
    if (!d.slotRevTypes) d.slotRevTypes = {};
    for (const type of types) {
      d.slotRevTypes[type] = (d.slotRevTypes[type] ?? 0) + 1;
      const b = batches?.[type];
      if (!d.slotRevSamples) d.slotRevSamples = [];
      if (d.slotRevSamples.length < 12) {
        d.slotRevSamples.push({ type, slotRev: b?.__slotRev, packRev: b?.__packRev, applied: this.appliedSlotRevOf(type, b), synced: b?.__synced, items: b?.items?.length });
      }
      const rev = (b?.__slotRev ?? 0) >>> 0;
      this.slotRevApplied.set(type, rev);
      this.enqueueDirtyBatchType(type);
    }
    return true;
  }

  finishBatch(limit = -1, packTimeMs = -1, skipFull = false, priorityKeys?: ReadonlyMap<string, number>): number {
    this.appendDirtyTypes ??= new Set<string>();
    this.inPlaceRemovedTypes ??= new Set<string>();
    this.pendingFlushTypes ??= new Set<string>();
    this.pendingFlushRemoved ??= new Set<any>();
    this.enqueueSlotRevDirty();
    const pending =
      this.needsRefresh ||
      this.dirtyAll ||
      this.dirtyBatchTypes.size > 0 ||
      this.dirtyBlockKeys.size > 0 ||
      this.hasPendingFlush() ||
      this.hasDeadSweepDirty();
    let packed = 0;
    if (pending) {
      if (!this.hasPendingFlush()) this.needsRefresh = false;
      this.recomputeTotal();
      packed = this.refreshMeshes(limit, packTimeMs, skipFull, priorityKeys);
      if (!this.hasPendingFlush()) this.needsRefresh = false;
      if (!this.hasPendingDirty()) this.packTimeCap = false;
    }
    this.ensureFx();
    this.flushRubble();
    return packed;
  }

  private hasPendingFlush(): boolean {
    return (this.pendingFlushTypes?.size ?? 0) > 0 || (this.pendingRemovedBlocks?.length ?? 0) > 0;
  }

  private hasDeadSweepDirty(): boolean {
    const batches = this.city?.batches;
    if (!batches) return false;
    for (const type of Object.keys(batches)) {
      const b = batches[type];
      if (b && (b as { __lodDeadNeedSweep?: boolean }).__lodDeadNeedSweep === true) return true;
    }
    return false;
  }

  hasPendingDirty(): boolean {
    return (
      this.needsRefresh ||
      this.dirtyAll ||
      this.dirtyBatchTypes.size > 0 ||
      this.dirtyBlockKeys.size > 0 ||
      this.slotRevDirtyTypes() ||
      this.hasPendingFlush()
    );
  }

  hasFullDirty(): boolean {
    if (
      this.dirtyAll ||
      this.fullDirtyTypes.size > 0 ||
      this.pendingFlushTypes.size > 0 ||
      this.slotRevDirtyTypes()
    ) {
      return true;
    }
    for (const type of this.dirtyBatchTypes) {
      if (!this.typeIncrementalEligibleNow(type) && !this.typeAppendEligibleNow(type)) return true;
    }
    return false;
  }

  private typeIncrementalEligibleNow(type: string): boolean {
    if (ATLAS_TYPES.has(type)) return false;
    if (this.fullDirtyTypes.has(type) || this.pendingFlushTypes.has(type)) return false;
    const batch = this.city?.batches?.[type];
    if (!batch) return false;
    const slotRevNow = (batch.__slotRev ?? 0) >>> 0;
    if (
      batch.__key !== type ||
      batch.__packRev !== slotRevNow ||
      batch.__synced !== (batch.items?.length ?? 0) ||
      !Array.isArray(batch.__visibleItems) ||
      batch.__lodBlockState === undefined ||
      !Array.isArray(batch.__packedByTier) ||
      !Array.isArray(batch.__trisByTier) ||
      batch.__lodLowDroppedByBlock === undefined
    ) {
      return false;
    }
    return true;
  }

  private typeAppendEligibleNow(type: string): boolean {
    if (ATLAS_TYPES.has(type)) return false;
    if (!(this.appendDirtyTypes ??= new Set<string>()).has(type)) return false;
    if (this.fullDirtyTypes.has(type) || this.pendingFlushTypes.has(type)) return false;
    const batch = this.city?.batches?.[type];
    if (!batch) return false;
    const slotRevNow = (batch.__slotRev ?? 0) >>> 0;
    return (
      batch.__key === type &&
      batch.__packRev === slotRevNow &&
      Array.isArray(batch.__visibleItems) &&
      batch.__lodBlockState !== undefined &&
      Array.isArray(batch.__packedByTier) &&
      Array.isArray(batch.__trisByTier) &&
      batch.__lodLowDroppedByBlock !== undefined
    );
  }

  hasIncrementalDirty(): boolean {
    if (this.dirtyAll || !this.city) return false;
    if (this.hasDeadSweepDirty()) return true;
    for (const type of this.dirtyBatchTypes) {
      if (this.typeIncrementalEligibleNow(type) || this.typeAppendEligibleNow(type)) return true;
    }
    for (const key of this.dirtyBlockKeys) {
      const block = this.blockByKey.get(key);
      const bi = block?.__k7BatchItems as Record<string, any[]> | undefined;
      if (!bi) continue;
      for (const t of Object.keys(bi)) {
        if (bi[t]?.length && (this.typeIncrementalEligibleNow(t) || this.typeAppendEligibleNow(t))) return true;
      }
    }
    return false;
  }

  pendingDirtyForBlock(key: string): boolean {
    if (!this.blockByKey.has(key)) return false;
    if (this.dirtyBlockKeys.has(key)) return true;
    const block = this.blockByKey.get(key);
    const bi = block?.__k7BatchItems as Record<string, any[]> | undefined;
    if (!bi) return false;
    for (const type of Object.keys(bi)) {
      if (!bi[type]?.length) continue;
      if (this.dirtyBatchTypes.has(type)) return true;
      if (this.fullDirtyTypes.has(type)) return true;
      if (this.pendingFlushTypes.has(type)) return true;
      const batch = this.city?.batches?.[type];
      if (batch && (((batch.__slotRev ?? 0) >>> 0) !== this.appliedSlotRevOf(type, batch))) return true;
    }
    return false;
  }

  packedSeqOf(key: string): number {
    const block = this.blockByKey.get(key);
    if (!block) return 0;
    const seq = block.__k7PackedSeq as number | undefined;
    return typeof seq === "number" ? seq : 0;
  }

  lastPackIncrementalOf(key: string): boolean | null {
    const block = this.blockByKey.get(key);
    if (!block) return null;
    return block.__k7PackIncremental === true;
  }

  packedTierOf(key: string): number | null {
    const block = this.blockByKey.get(key);
    if (!block) return null;
    const id = block.__k7LodId as number;
    const batches = this.city?.batches;
    if (!batches) return null;
    const bi = block.__k7BatchItems as Record<string, any[]> | undefined;
    if (!bi) return null;
    let found: number | null = null;
    for (const type of Object.keys(bi)) {
      if (!bi[type]?.length) continue;
      const map = batches[type]?.__lodBlockState as Record<number, number> | undefined;
      if (!map || !(id in map)) return null;
      const tier = map[id] === 0 ? -1 : map[id] - 1;
      if (found === null) found = tier;
      else if (found !== tier) return null;
    }
    return found;
  }

  accountSkippedBatches(): void {
    this.skippedBatches += this.liveBatchCount;
  }

  exitBlock(key: string, defer = false): void {
    if (!this.city) return;
    const spec = this.specByKey.get(key);
    const block = this.blockByKey.get(key);
    const cacheable = block && spec ? this.isCacheableBlock(block, key) : false;
    if (block) {
      const lodId = block.__k7LodId;
      for (const batch of Object.values<any>(this.city.batches ?? {})) {
        if (batch?.__lodBlockState) delete batch.__lodBlockState[lodId];
      }
      this.purgePendingForBlock(block);
      this.tombstoneBlockParts(block);
      this.pendingRemovedBlocks.push(block);
      const removedBatchItems = block.__k7BatchItems as Record<string, any[]> | undefined;
      if (removedBatchItems) {
        const appendDirtyTypes = (this.appendDirtyTypes ??= new Set<string>());
        const inPlaceRemovedTypes = (this.inPlaceRemovedTypes ??= new Set<string>());
        this.pendingFlushTypes ??= new Set<string>();
        this.pendingFlushRemoved ??= new Set<any>();
        const unhandledRemovalTypes = new Set<string>();
        if (typeof (this as any).hideBlockItemsInPlace === "function") {
          const changedByBatch = new Map<any, Array<{ slot: number; tier: number }>>();
          this.hideBlockItemsInPlace(block, changedByBatch, unhandledRemovalTypes);
          if (changedByBatch.size > 0 && typeof (this as any).compactHiddenBatches === "function") {
            this.compactHiddenBatches(changedByBatch);
          }
        } else {
          for (const type of Object.keys(removedBatchItems)) unhandledRemovalTypes.add(type);
        }
        for (const type of Object.keys(removedBatchItems)) {
          const list = removedBatchItems[type];
          if (!list || list.length === 0) continue;
          const gd: any = {};
          const dd = gd.__k7Gate820 && typeof gd.__k7Gate820 === "object" ? gd.__k7Gate820 : (gd.__k7Gate820 = {});
          dd.exitBlocks = (dd.exitBlocks ?? 0) + 1;
          if (!dd.exitTypes) dd.exitTypes = {};
          dd.exitTypes[type] = (dd.exitTypes[type] ?? 0) + 1;
          if (unhandledRemovalTypes.has(type)) {
            dd.exitUnhandled = (dd.exitUnhandled ?? 0) + 1;
            appendDirtyTypes.delete(type);
            inPlaceRemovedTypes.delete(type);
          } else {
            inPlaceRemovedTypes.add(type);
            appendDirtyTypes.add(type);
            if (typeof (this as any).enqueueDirtyBatchType === "function") this.enqueueDirtyBatchType(type, false);
          }
          this.pendingFlushTypes.add(type);
          for (let i = 0; i < list.length; i += 1) this.pendingFlushRemoved.add(list[i]);
        }
      }
      if (spec) {
        const idx = spec.localO * GLOBAL_COLS + spec.localS;
        if (this.city.blocks[idx] === block) {
          this.city.blocks[idx] = stubBlock(spec.localO, spec.localS, FULL_GRID_ORIGIN);
        }
      }
      const signCount = typeof block.__k7SignCount === "number" ? block.__k7SignCount : 0;
      this.signPartTotal = Math.max(0, this.signPartTotal - signCount);
      if (this.signColorKey === key) {
        const found = this.signColorFromCityParts();
        this.signColorHexValue = found.color;
        this.signColorKey = found.color === "none" ? null : found.key;
      }
      this.blockKeys.delete(block);
    }
    this.activeKeys.delete(key);
    this.blockByKey.delete(key);
    this.specByKey.delete(key);
    this.ruinedKeys.delete(key);
    this.lodBlocksDirty = true;
    this.progressSig.delete(key);
    this.removeRubbleForKey(key);
    if (cacheable && block && spec) this.cacheBlock(key, block, spec);
    if (block && typeof block.failed === "number" && Number.isFinite(block.failed)) {
      this.restoreCityCollapsed();
    }
    this.packTimeCap = true;
    // 口径：exitBlock 调用次数（含无 block 早退路径，见字段声明处注释）
    this.exitBlockRefreshCalls += 1;
    if (defer) {
      this.needsRefresh = true;
    } else {
      this.flushRemovedBlocks();
      this.recomputeTotal();
      this.needsRefresh = true;
    }
  }

  private tombstoneBlockParts(block: any): void {
    let tombstoned = 0;
    for (const part of block?.parts ?? []) {
      if (part && part.id !== undefined && this.city?.parts?.[part.id] === part) {
        this.city.parts[part.id] = { dead: true, items: [], id: part.id, __releasedTombstone: true };
        this.tombstoneCount += 1;
        tombstoned += 1;
      }
    }
    // 替换后 dead part 的 items 变为空，collectDeadItems 的死集随之改变 → 必须失效版本缓存
    if (tombstoned > 0) this.bumpDeadVer();
  }

  private flushRemovedBlocks(limit = -1): void {
    if (!this.city) return;
    this.inPlaceRemovedTypes ??= new Set<string>();
    this.appendDirtyTypes ??= new Set<string>();
    this.pendingFlushTypes ??= new Set<string>();
    this.pendingFlushRemoved ??= new Set<any>();
    this.pendingRemovedBlocks ??= [];
    const hasPending =
      (this.pendingRemovedBlocks?.length ?? 0) > 0 ||
      (this.pendingFlushTypes?.size ?? 0) > 0 ||
      (this.pendingFlushRemoved?.size ?? 0) > 0;
    if (hasPending) {
      const flushStart = performance.now();
      const types = [...this.pendingFlushTypes];
      const maxTypes = limit < 0 ? types.length : Math.max(0, limit);
      let visited = 0;
      for (let ti = 0; ti < types.length && ti < maxTypes; ti += 1) {
        if (ti > 0 && limit >= 0 && performance.now() - flushStart > K7_FLUSH_TIME_MS) break;
        const type = types[ti];
        this.pendingFlushTypes.delete(type);
        const batch = this.city.batches?.[type];
        const inPlace = this.inPlaceRemovedTypes.has(type);
        this.inPlaceRemovedTypes.delete(type);
        const g: any = {};
        const d = g.__k7Gate820 && typeof g.__k7Gate820 === "object" ? g.__k7Gate820 : (g.__k7Gate820 = {});
        d.flushTypes = (d.flushTypes ?? 0) + 1;
        if (inPlace) d.flushInPlace = (d.flushInPlace ?? 0) + 1;
        else d.flushNotInPlace = (d.flushNotInPlace ?? 0) + 1;
        if (!batch || !Array.isArray(batch.items)) continue;
        const items = batch.items;
        let write = 0;
        let removedAny = false;
        for (let i = 0; i < items.length; i += 1) {
          visited += 1;
          const it = items[i];
          if (this.pendingFlushRemoved.delete(it)) removedAny = true;
          else items[write++] = it;
        }
        if (!removedAny) continue;
        items.length = write;
        if (!inPlace) {
          batch.__synced = 0;
          batch.__slotRev = (batch.__slotRev ?? 0) + 1;
          if (batch.__packRev === undefined) batch.__packRev = APPLIED_REV_DEFAULT;
        }
      }
      this.removeItemVisits += visited;
      if (limit < 0 || this.pendingFlushTypes.size === 0) {
        this.pendingRemovedBlocks = [];
        this.pendingFlushTypes.clear();
        this.pendingFlushRemoved.clear();
      }
    }
    const partsLen = this.city.parts?.length ?? 0;
    const thresholdReached =
      this.tombstoneCount >= K7_COMPACT_MIN_TOMBSTONES &&
      this.tombstoneCount * K7_COMPACT_MIN_RATIO >= partsLen;
    if (this.tombstoneCount > 0 && (limit < 0 || thresholdReached)) {
      this.compactRequested = true;
    }
    const flushDrained =
      this.pendingRemovedBlocks.length === 0 &&
      this.pendingFlushTypes.size === 0 &&
      this.pendingFlushRemoved.size === 0;
    const allowCompact = limit >= 0 && flushDrained;
    let job = this.compactJob;
    if (job && (!allowCompact || this.retireCalls !== this.compactJobRetireCalls)) {
      if (this.retireCalls !== this.compactJobRetireCalls) {
        this.compactJob = null;
        this.compactJobRetireCalls = -1;
      }
      return;
    }
    if (!job) {
      if (!this.compactRequested || !allowCompact || this.tombstoneCount <= 0) return;
      job = beginCompactReleasedParts(this.city);
      if (!job) return;
      this.compactPartsVisits += partsLen;
      this.compactJob = job;
      this.compactJobRetireCalls = this.retireCalls;
    }
    const finished = stepCompactReleasedParts(job, K7_COMPACT_TIME_MS);
    if (!finished) return;
    this.compactJob = null;
    this.compactJobRetireCalls = -1;
    if (job.aborted) return;
    this.tombstoneCount = 0;
    this.compactRequested = false;
    // 压缩删除 tombstone（items 已为空，死集理论上不变）；保守 bump 以同步 part 重编号后的缓存口径
    if (job.removed > 0) this.bumpDeadVer();
  }

  private removeRubbleForKey(key: string): void {
    this.fx?.rubble?.removeKey?.(key);
    this.rubbleReplayKeys.delete(key);
    this.pendingRubbleKeys.delete(key);
    this.playedRubbleSig.delete(key);
  }

  private armRubbleReplay(key: string, entry: LedgerRubbleEntry | null | undefined): void {
    if (!entry) return;
    if (entry.collapsed === true) {
      this.rubbleReplayKeys.delete(key);
      this.pendingRubbleKeys.delete(key);
      return;
    }
    if (!rubbleEntrySig(entry)) return;
    this.rubbleReplayKeys.add(key);
  }

  private collectBatchRefs(block: any, types: Iterable<string>, out: Set<any>): void {
    const bi = block?.__k7BatchItems as Record<string, any[]> | undefined;
    if (!bi) return;
    for (const type of types) {
      for (const it of bi[type] ?? []) {
        if (it?.b) out.add(it.b);
      }
    }
  }

  private bumpDeadVer(untracked = true): void {
    if (!this.city) return;
    const c = this.city as { __k7DeadVer?: number; __k7DeadUntrackedVer?: number };
    // 回绕安全：与 k7Build/host 读取侧同口径 >>> 0（2^32 次翻转实际不可达，仅保证比较一致）
    c.__k7DeadVer = ((typeof c.__k7DeadVer === "number" ? c.__k7DeadVer : 0) + 1) >>> 0;
    if (untracked) {
      c.__k7DeadUntrackedVer = ((typeof c.__k7DeadUntrackedVer === "number" ? c.__k7DeadUntrackedVer : 0) + 1) >>> 0;
    }
  }

  private collectNewDeadIds(block: any, out: Map<any, number[]>): void {
    const bi = block?.__k7BatchItems as Record<string, any[]> | undefined;
    if (!bi) return;
    for (const type of Object.keys(bi)) {
      for (const it of bi[type] ?? []) {
        const batch = it?.b;
        if (!batch) continue;
        let ids = out.get(batch);
        if (!ids) {
          ids = [];
          out.set(batch, ids);
        }
        ids.push(packItemIdOf(it));
      }
    }
  }

  // 一次扫描 city.parts，直接按目标 batch 产出排序后的死项 id（与 collectDeadItems 同口径：
  // allDead 且非 staged 且未 done 的块 held 时其 dead 项不计入）。返回 null 表示无法扫描 → 回退全城缓存。
  private collectDeadIdsForBatches(batches: any[], pending: readonly any[]): Map<any, number[]> | null {
    const parts = this.city?.parts;
    if (!Array.isArray(parts)) return null;
    const targetSet = new Set(batches);
    const out = new Map<any, number[]>();
    for (const b of batches) out.set(b, []);
    const pendingBlocks = new Set<any>();
    if (pending) for (const entry of pending) pendingBlocks.add(entry?.b);
    const heldBlocks = new Map<any, boolean>();
    for (const p of parts) {
      if (!p || !p.dead) continue;
      const block = p.b;
      if (pending && block && Array.isArray(block.parts) && block.parts.length > 0) {
        let held = heldBlocks.get(block);
        if (held === undefined) {
          let allDead = true;
          for (const bp of block.parts) {
            if (bp && !bp.dead) {
              allDead = false;
              break;
            }
          }
          const done = block.failed === 0 && !pendingBlocks.has(block);
          held = allDead && block.__k7Staged !== true && !done;
          heldBlocks.set(block, held);
        }
        if (held) continue;
      }
      for (const it of p.items ?? []) {
        const b = it?.b;
        if (!b || !targetSet.has(b)) continue;
        const ids = out.get(b);
        if (ids) ids.push(packItemIdOf(it));
      }
    }
    return out;
  }

  private mergeDeadIds(prev: readonly number[], added: readonly number[]): number[] {
    if (added.length === 0) return prev as number[];
    const extra = added.slice().sort((a, b) => a - b);
    const out: number[] = [];
    let i = 0;
    let j = 0;
    let last = -1;
    while (i < prev.length || j < extra.length) {
      let v: number;
      if (j >= extra.length || (i < prev.length && prev[i] <= extra[j])) v = prev[i++];
      else v = extra[j++];
      if (v !== last) {
        out.push(v);
        last = v;
      }
    }
    return out;
  }

  private syncBatchDeadSigs(
    changedByBatch: Map<any, Array<{ slot: number; tier: number }>>,
    excluded?: Set<any>,
    addedByBatch?: Map<any, number[]>,
    preVer?: number,
    retiredBlocks?: Set<any>,
  ): void {
    if (!this.city) return;
    const c = this.city as { __k7DeadVer?: number; __k7DeadDirtySeq?: number; __k7DeadUntrackedVer?: number };
    if (typeof c.__k7DeadVer !== "number") return;
    const ver = c.__k7DeadVer >>> 0;
    const dirtySeq = typeof c.__k7DeadDirtySeq === "number" ? c.__k7DeadDirtySeq >>> 0 : 0;
    const untrackedVer = typeof c.__k7DeadUntrackedVer === "number" ? c.__k7DeadUntrackedVer >>> 0 : 0;
    let pendingBlocks: Set<any> | null = null;
    const blockHeldCache = new Map<any, boolean>();
    const isBlockHeld = (block: any): boolean => {
      let held = blockHeldCache.get(block);
      if (held !== undefined) return held;
      const parts = block?.parts;
      if (!Array.isArray(parts)) {
        blockHeldCache.set(block, false);
        return false;
      }
      if (!pendingBlocks) {
        pendingBlocks = new Set<any>();
        for (const entry of this.city?.pending ?? []) pendingBlocks.add(entry?.b);
      }
      let allDead = true;
      for (const bp of parts) {
        if (bp && !bp.dead) {
          allDead = false;
          break;
        }
      }
      const done = block.failed === 0 && !pendingBlocks.has(block);
      held = allDead && block.__k7Staged !== true && !done;
      blockHeldCache.set(block, held);
      return held;
    };
    const targets: any[] = [];
    const seenTargets = new Set<any>();
    for (const batch of changedByBatch.keys()) {
      if (!batch || excluded?.has(batch) || seenTargets.has(batch)) continue;
      seenTargets.add(batch);
      targets.push(batch);
    }
    if (addedByBatch) {
      for (const batch of addedByBatch.keys()) {
        if (!batch || excluded?.has(batch) || seenTargets.has(batch)) continue;
        seenTargets.add(batch);
        targets.push(batch);
      }
    }
    if (targets.length === 0) return;
    const missing: any[] = [];
    for (const batch of targets) {
      const prev = Array.isArray(batch.__lodDeadIds) ? batch.__lodDeadIds as number[] : null;
      const dirty = batch.__lodDeadDirtyBlocks;
      const dirtySet = dirty instanceof Set ? dirty : null;
      const versionFresh = preVer !== undefined && batch.__lodDeadVer === preVer;
      const prevUntracked = typeof batch.__lodDeadUntrackedVer === "number" ? batch.__lodDeadUntrackedVer >>> 0 : 0;
      const untrackedFresh = prevUntracked === untrackedVer;
      let dirtyCovered = false;
      if (!versionFresh && dirtySet && retiredBlocks) {
        dirtyCovered = true;
        for (const b of dirtySet) {
          if (!retiredBlocks.has(b)) {
            dirtyCovered = false;
            break;
          }
        }
      }
      const added = addedByBatch?.get(batch);
      if (!prev || preVer === undefined) {
        missing.push(batch);
        continue;
      }
      // 未登记 dirty 的版本 bump（tombstone/compact/直接写 __k7DeadVer）→ 必须按当前死集重算。
      if (!untrackedFresh) {
        missing.push(batch);
        continue;
      }
      if (versionFresh || dirtyCovered) {
        if (added && added.length > 0) {
          const merged = this.mergeDeadIds(prev, added);
          batch.__lodDeadIds = merged;
          batch.__lodDeadSig = deadSigOfIds(merged);
        }
        batch.__lodDeadVer = ver;
        batch.__lodDeadSeq = dirtySeq;
        batch.__lodDeadUntrackedVer = untrackedVer;
        if (dirtySet) {
          if (retiredBlocks) for (const b of retiredBlocks) dirtySet.delete(b);
          if (dirtySet.size === 0) {
            batch.__lodDeadDirtyBlocks = null;
            batch.__lodDeadDirtyParts = null;
          }
        }
        continue;
      }
      // dirty 块级增量：prev 过滤掉脏项 + 脏块当前 dead 项 + 本轮 added（仅复活/held 才收集删除，新增走有序归并）
      let removedIds: number[] | null = null;
      const addIds: number[] = [];
      if (dirtySet) {
        const dirtyPartsMap = batch.__lodDeadDirtyParts instanceof Map ? batch.__lodDeadDirtyParts as Map<any, Set<any>> : null;
        for (const block of dirtySet) {
          const parts = block?.parts;
          if (!Array.isArray(parts)) continue;
          const held = isBlockHeld(block);
          if (held) {
            for (const p of parts) {
              if (!p) continue;
              for (const it of p.items ?? []) {
                if (it && it.b === batch) (removedIds ?? (removedIds = [])).push(packItemIdOf(it));
              }
            }
            continue;
          }
          const changed = dirtyPartsMap?.get(block);
          if (changed && changed.size > 0) {
            for (const p of changed) {
              if (!p) continue;
              for (const it of p.items ?? []) {
                if (!it || it.b !== batch) continue;
                const id = packItemIdOf(it);
                if (p.dead) addIds.push(id);
                else (removedIds ?? (removedIds = [])).push(id);
              }
            }
            continue;
          }
          // 无脏 part 记录（整块 dirty，如 tick/structural/collapse/held 翻转）：按整块重算
          for (const p of parts) {
            if (!p) continue;
            for (const it of p.items ?? []) {
              if (!it || it.b !== batch) continue;
              const id = packItemIdOf(it);
              (removedIds ?? (removedIds = [])).push(id);
              if (p.dead) addIds.push(id);
            }
          }
        }
      }
      if (added) for (const id of added) addIds.push(id);
      let merged: number[];
      if (addIds.length === 0 && !removedIds) {
        merged = prev;
      } else {
        let kept: number[] = prev;
        if (removedIds) {
          const removedSet = new Set<number>(removedIds);
          kept = [];
          for (let i = 0; i < prev.length; i += 1) {
            const id = prev[i];
            if (!removedSet.has(id)) kept.push(id);
          }
        }
        if (addIds.length === 0) {
          merged = kept;
        } else {
          addIds.sort((a, b) => a - b);
          merged = new Array<number>(kept.length + addIds.length);
          let mi = 0;
          let i = 0;
          let j = 0;
          let last = -1;
          let first = true;
          while (i < kept.length || j < addIds.length) {
            let v: number;
            if (j >= addIds.length || (i < kept.length && kept[i] <= addIds[j])) v = kept[i++];
            else v = addIds[j++];
            if (first || v !== last) {
              merged[mi++] = v;
              last = v;
              first = false;
            }
          }
          merged.length = mi;
        }
      }
      batch.__lodDeadSig = deadSigOfSortedIds(merged);
      batch.__lodDeadIds = merged;
      batch.__lodDeadVer = ver;
      batch.__lodDeadSeq = dirtySeq;
      batch.__lodDeadUntrackedVer = untrackedVer;
      batch.__lodDeadDirtyBlocks = null;
      batch.__lodDeadDirtyParts = null;
      batch.__lodDeadNeedSweep = true;
    }
    if (missing.length === 0) return;
    const pending = this.city.pending ?? [];
    let idsByBatch = this.collectDeadIdsForBatches(missing, pending);
    if (idsByBatch === null) {
      const deadItems = collectDeadItemsCached(this.city, pending);
      idsByBatch = new Map<any, number[]>();
      for (const batch of missing) {
        const ids: number[] = [];
        if (deadItems) {
          for (const it of deadItems) {
            if (it && (it as { b?: unknown }).b === batch) ids.push(packItemIdOf(it as object));
          }
        }
        idsByBatch.set(batch, ids);
      }
    }
    for (const batch of missing) {
      const ids = idsByBatch.get(batch) ?? [];
      batch.__lodDeadSig = deadSigOfIds(ids);
      batch.__lodDeadIds = ids;
      batch.__lodDeadVer = ver;
      batch.__lodDeadSeq = dirtySeq;
      batch.__lodDeadUntrackedVer = untrackedVer;
      batch.__lodDeadDirtyBlocks = null;
      batch.__lodDeadDirtyParts = null;
      // 版本滞后 batch 的死集变化未经过原地消隐：dead 项可能仍占可见槽，标记下次增量先清槽
      batch.__lodDeadNeedSweep = true;
    }
  }

  private purgePendingForBlock(block: any): void {
    const pending = this.city?.pending;
    if (!block || !Array.isArray(pending)) return;
    let removed = false;
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      if (pending[i]?.b === block) {
        pending.splice(i, 1);
        removed = true;
      }
    }
    if (removed) this.bumpDeadVer();
  }

  private purgeStalePending(): void {
    const pending = this.city?.pending;
    if (!Array.isArray(pending) || pending.length === 0) return;
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      const b = pending[i]?.b;
      if (!b || !this.blockKeys.has(b)) pending.splice(i, 1);
    }
  }

  private restoreCityCollapsed(): void {
    if (!this.city) return;
    let collapsed = 0;
    for (const key of this.activeKeys) {
      const b = this.blockByKey.get(key);
      if (b && Number.isFinite(b.failed)) collapsed += 1;
    }
    this.city.collapsed = collapsed;
  }

  private recomputeTotal(): void {
    if (!this.city) return;
    let total = 0;
    for (const key of this.activeKeys) {
      const b = this.blockByKey.get(key);
      if (b && !b.park && typeof b.shell === "number") total += b.shell;
    }
    this.city.total = total;
  }

  private flushRubble(): void {
    const rubble = this.fx?.rubble;
    if (!rubble) return;
    if (!this.rubbleReady) {
      const moving = rubble.moving;
      if (!moving || !moving.brick || !moving.chip) return;
      this.rubbleReady = true;
    }
    if (this.rubblePendingAll) {
      this.rubblePendingAll = false;
      for (const key of [...this.rubbleReplayKeys]) {
        const spec = this.specByKey.get(key);
        if (spec && this.blockByKey.has(key)) this.spawnRubbleForKey(spec, key);
      }
    }
    if (this.pendingRubbleKeys.size > 0) {
      const keys = [...this.pendingRubbleKeys];
      this.pendingRubbleKeys.clear();
      for (const key of keys) {
        const spec = this.specByKey.get(key);
        if (spec && this.blockByKey.has(key)) this.spawnRubbleForKey(spec, key);
      }
    }
    // 每次 flush 也尝试回放已 arm 但之前 rubble 未 ready 的 key（换档/当场塌落都能建 rubble+mound）
    if (this.rubbleReplayKeys.size > 0) {
      for (const key of [...this.rubbleReplayKeys]) {
        const spec = this.specByKey.get(key);
        if (spec && this.blockByKey.has(key)) this.spawnRubbleForKey(spec, key);
      }
    }
  }

  private spawnRubbleForKey(spec: WindowBlock, key: string): void {
    const entry = this.ledger ? resolveEntityState(this.ledger, this.seed, key) : null;
    const rubble = this.fx?.rubble;
    if (!entry || !rubble || !this.rubbleReady || typeof rubble.placeSettled !== "function") return;
    const sig = rubbleEntrySig(entry);
    if (!sig) {
      this.rubbleReplayKeys.delete(key);
      return;
    }
    const collapsed = entry.collapsed === true;
    if (collapsed) {
      this.rubbleReplayKeys.delete(key);
      return;
    }
    if (this.playedRubbleSig.get(key) === sig) {
      this.rubbleReplayKeys.delete(key);
      return;
    }
    const deadKinds = (entry.deadParts ?? [])
      .map((partKey) => {
        const idx = partKey.lastIndexOf(":");
        return idx >= 0 ? partKey.slice(idx + 1) : partKey;
      })
      .filter((k) => k.length > 0);
    const total = rubblePieceCount(entry);
    const thickness: Record<string, number> = rubble.thickness ?? {};
    for (let i = 0; i < total; i += 1) {
      const h = hashString32(`${key}|${sig}|${i}`);
      const r1 = (h & 0xffff) / 0xffff;
      const r2 = ((h >>> 8) & 0xffff) / 0xffff;
      const r3 = ((h >>> 16) & 0xffff) / 0xffff;
      const r4 = (Math.imul(h, 2654435761) >>> 0) / 0xffffffff;
      const partKind = deadKinds.length > 0 ? deadKinds[i % deadKinds.length] : "wall";
      let kind = rubbleKindOfPart(partKind);
      if ((i & 1) === 1) kind = ODD_BRICK_KIND[kind] ?? kind;
      const dx = (r1 * 2 - 1) * 8.6;
      const dz = (r2 * 2 - 1) * 8.6;
      const scale = 0.32 + r4 * 0.55;
      const sy = scale * 0.75;
      const sz = scale * 0.9;
      const lx = spec.localX + dx;
      const lz = spec.localZ + dz;
      const lift = Math.max(0.027, sy * (thickness[kind] ?? 0.2));
      const ground = typeof rubble.floor === "function" ? rubble.floor(lx, lz) : 0;
      const y = ground + lift * 0.83 + 0.02;
      const color = new THREE.Color(RUBBLE_COLOR_BY_KIND[kind] ?? 0xb26b4f);
      rubble.placeSettled(
        kind,
        lx,
        y,
        lz,
        color,
        scale,
        sy,
        sz,
        (r1 * 2 - 1) * 0.9,
        r2 * Math.PI * 2,
        (r3 * 2 - 1) * 0.9,
        key,
      );
    }
    this.playedRubbleSig.set(key, sig);
    this.rubbleReplayKeys.delete(key);
  }

  private hideBlockItemsInPlace(
    block: any,
    outChangedByBatch?: Map<any, Array<{ slot: number; tier: number }>>,
    outUnhandledTypes?: Set<string>,
  ): boolean {
    const batchItems = block?.__k7BatchItems as Record<string, any[]> | undefined;
    if (!batchItems) return true;
    const changedByBatch = outChangedByBatch ?? new Map<any, Array<{ slot: number; tier: number }>>();
    let unhandled = 0;
    for (const type of Object.keys(batchItems)) {
      const arr = batchItems[type];
      if (!arr || arr.length === 0) continue;
      let typeUnhandled = false;
      for (const it of arr) {
        if (!it) continue;
        const tier = it.__k7Tier;
        if (tier === undefined) {
          unhandled += 1;
          typeUnhandled = true;
          const g: any = {};
          const d = g.__k7Gate820 && typeof g.__k7Gate820 === "object" ? g.__k7Gate820 : (g.__k7Gate820 = {});
          d.tierUndef = (d.tierUndef ?? 0) + 1;
          continue;
        }
        if (tier < 0) continue;
        const slot = it.__k7Slot;
        const batch = (this.city?.batches?.[type] as any) ?? it.b;
        const mesh = batch?.mesh;
        if (!mesh || typeof slot !== "number" || slot < 0) {
          unhandled += 1;
          typeUnhandled = true;
          const g: any = {};
          const d = g.__k7Gate820 && typeof g.__k7Gate820 === "object" ? g.__k7Gate820 : (g.__k7Gate820 = {});
          d.meshMissing = (d.meshMissing ?? 0) + 1;
          continue;
        }
        const hiddenSlot = (mesh.__capacity ?? ((batch.items?.length ?? 0) + 1)) - 1;
        if (slot !== hiddenSlot) {
          const slots = changedByBatch.get(batch);
          const entry = { slot, tier };
          if (slots) slots.push(entry);
          else changedByBatch.set(batch, [entry]);
        }
        it.__k7Tier = -1;
        it.__k7Slot = hiddenSlot;
        it.b = batch;
        this.retireInPlaceVisits += 1;
      }
      if (typeUnhandled && outUnhandledTypes) outUnhandledTypes.add(type);
    }
    if (!outChangedByBatch) this.compactHiddenBatches(changedByBatch);
    return unhandled === 0;
  }

  private uploadMovedRange(mesh: any, lo: number, hi: number): void {
    if (hi <= lo) return;
    let ranges = 0;
    const im = mesh?.instanceMatrix;
    if (im) {
      im.clearUpdateRanges?.();
      im.addUpdateRange?.(lo * 16, (hi - lo) * 16);
      im.needsUpdate = true;
      ranges += 1;
    }
    const ic = mesh?.instanceColor;
    if (ic) {
      ic.clearUpdateRanges?.();
      ic.addUpdateRange?.(lo * 3, (hi - lo) * 3);
      ic.needsUpdate = true;
      ranges += 1;
    }
    this.hostUploadRanges += ranges;
  }

  private compactHiddenBatches(changedByBatch: Map<any, Array<{ slot: number; tier: number }>>): void {
    for (const [batch, entries] of changedByBatch) {
      if (!entries || entries.length === 0) continue;
      const mesh = batch?.mesh;
      if (!mesh) continue;
      this.hostUploadSlots += entries.length;
      const slotItems = batch.__slotItems as any[] | undefined;
      const order = Array.isArray(batch.__packedOrder) ? (batch.__packedOrder as any[]) : null;
      if (!Array.isArray(slotItems)) {
        const slots = entries.map((e) => e.slot).sort((a, b) => a - b);
        const im = mesh.instanceMatrix;
        if (!im) continue;
        const zero = ZERO_PACK_MATRIX;
        const capacity = typeof mesh.__capacity === "number" ? mesh.__capacity : (mesh.instanceMatrix?.count ?? mesh.count);
        for (const slot of slots) {
          if (slot >= 0 && slot < capacity) mesh.setMatrixAt(slot, zero);
        }
        im.clearUpdateRanges?.();
        let start = slots[0];
        let prev = start;
        let ranges = 0;
        for (let i = 1; i < slots.length; i += 1) {
          const s = slots[i];
          if (s === prev) continue;
          if (s === prev + 1) {
            prev = s;
            continue;
          }
          im.addUpdateRange?.(start * 16, (prev - start + 1) * 16);
          ranges += 1;
          start = s;
          prev = s;
        }
        im.addUpdateRange?.(start * 16, (prev - start + 1) * 16);
        ranges += 1;
        im.needsUpdate = true;
        this.hostUploadRanges += ranges;
        this.hostUploads += 1;
        continue;
      }
      const hid = new Map<number, number>();
      for (const e of entries) {
        if (typeof e.slot === "number" && e.slot >= 0 && !hid.has(e.slot)) hid.set(e.slot, e.tier);
      }
      const oldCount = Math.min(typeof mesh.count === "number" ? mesh.count : slotItems.length, slotItems.length);
      const removedByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
      for (const t of hid.values()) {
        if (t >= 0 && t < K7_HOST_TIER_COUNT) removedByTier[t] += 1;
      }
      const sorted = [...hid.keys()].filter((s) => s < oldCount).sort((a, b) => a - b);
      const moved: number[] = [];
      let end = oldCount - 1;
      for (const s of sorted) {
        if (s > end) break;
        while (end > s && hid.has(end)) {
          slotItems[end] = undefined;
          if (order) order[end] = undefined;
          end -= 1;
        }
        if (end > s) {
          const it = slotItems[end];
          slotItems[s] = it;
          slotItems[end] = undefined;
          if (order) {
            order[s] = order[end];
            order[end] = undefined;
          }
          if (it) {
            it.__k7Slot = s;
            mesh.setMatrixAt(s, it.m);
            if (it.c !== undefined) mesh.setColorAt(s, it.c);
          }
          moved.push(s);
          end -= 1;
        } else {
          slotItems[s] = undefined;
          if (order) order[s] = undefined;
          end -= 1;
        }
      }
      if (order) {
        for (let i = end + 1; i < order.length; i += 1) order[i] = undefined;
      }
      slotItems.length = end + 1;
      const newCount = end + 1;
      mesh.count = newCount;
      batch.__packedCount = newCount;
      batch.__filledCount = newCount;
      const trisPerInst = trianglesPerInstanceOf(mesh.geometry);
      const pbt = batch.__packedByTier;
      const tbt = batch.__trisByTier;
      for (let t = 0; t < K7_HOST_TIER_COUNT; t += 1) {
        const n = removedByTier[t];
        if (!n) continue;
        if (Array.isArray(pbt)) pbt[t] = Math.max(0, (pbt[t] ?? 0) - n);
        if (Array.isArray(tbt)) tbt[t] = Math.max(0, (tbt[t] ?? 0) - n * trisPerInst);
      }
      if (moved.length > 0) {
        moved.sort((a, b) => a - b);
        this.uploadMovedRange(mesh, moved[0], moved[moved.length - 1] + 1);
        this.hostUploads += 1;
      }
    }
  }

  private retireManyToRuin(doneKeys: string[]): void {
    if (!this.city) return;
    this.retireCalls += 1;
    const keys = doneKeys.filter((k) => !this.ruinedKeys.has(k) && this.blockByKey.has(k));
    if (keys.length === 0) return;
    const touched: string[] = [];
    const pending = this.city.pending ?? [];
    const changedByBatch = new Map<any, Array<{ slot: number; tier: number }>>();
    const excludedBatches = new Set<any>();
    const addedByBatch = new Map<any, number[]>();
    const retiredBlocks = new Set<any>();
    const deadVerField = this.city as { __k7DeadVer?: number };
    const preVer = typeof deadVerField.__k7DeadVer === "number" ? deadVerField.__k7DeadVer >>> 0 : undefined;
    let fallbackNeedsRefresh = false;
    for (const key of keys) {
      const block = this.blockByKey.get(key);
      if (!block) continue;
      // 只对真被打塌（failed===0 且无 pending）的块写账本 collapsed；pristine 不得退休为废墟
      if (!k7BlockDone(block, pending)) continue;
      retiredBlocks.add(block);
      this.purgePendingForBlock(block);
      if (block.failed !== 0) block.failed = 0;
      let newlyDead = false;
      for (const part of block.parts ?? []) {
        if (!part) continue;
        if (!part.dead) newlyDead = true;
        part.dead = true;
      }
      if (newlyDead) this.bumpDeadVer(false);
      block.__k7DeadGen = (block.__k7DeadGen ?? 0) + 1;
      const unhandledTypes = new Set<string>();
      if (!this.hideBlockItemsInPlace(block, changedByBatch, unhandledTypes)) {
        this.retireFallbackRepacks += 1;
        this.markBlockBatchDirty(block, unhandledTypes.size > 0 ? unhandledTypes : undefined);
        fallbackNeedsRefresh = true;
        this.collectBatchRefs(block, unhandledTypes, excludedBatches);
      }
      this.collectNewDeadIds(block, addedByBatch);
      this.destroyedCells.add(key);
      this.ruinedKeys.add(key);
      this.removeRubbleForKey(key);
      touched.push(key);
    }
    if (touched.length === 0) return;
    this.compactHiddenBatches(changedByBatch);
    this.syncBatchDeadSigs(changedByBatch, excludedBatches, addedByBatch, preVer, retiredBlocks);
    if (fallbackNeedsRefresh) this.needsRefresh = true;
    this.recomputeTotal();
    this.updateSignStatsFor(touched);
    for (const key of touched) this.ledgerDirtyKeys.add(key);
    this.syncLedger();
    for (const key of touched) {
      const fresh = this.ledger ? resolveEntityState(this.ledger, this.seed, key) : null;
      this.armRubbleReplay(key, fresh);
    }
  }

  private reconcileDoneBlocks(candidateKeys?: Iterable<string>): void {
    if (!this.city) return;
    this.reconcileCalls += 1;
    const pending = this.city.pending ?? [];
    const keys: string[] = [];
    const scan = candidateKeys ?? this.activeKeys;
    for (const key of scan) {
      if (this.ruinedKeys.has(key)) continue;
      const block = this.blockByKey.get(key);
      if (block && k7BlockDone(block, pending)) keys.push(key);
    }
    if (keys.length > 0) this.retireManyToRuin(keys);
  }

  reconcileFromLedger(): number {
    if (!this.ledger || !this.city) return 0;
    const ledger = this.ledger;
    const seed = this.seed;
    purgeGlobalBlockCacheByKey((key) => {
      const cachedEntry = resolveEntityState(ledger, seed, key);
      return cachedEntry?.collapsed === true || hasReplayableProgress(ledger.entries.get(key));
    });
    const keys: string[] = [];
    for (const key of this.activeKeys) {
      if (this.ruinedKeys.has(key)) continue;
      const entry = resolveEntityState(this.ledger, this.seed, key);
      if (entry?.collapsed === true) keys.push(key);
    }
    if (keys.length === 0) return 0;
    // 外部账本（如 damageEntity/off 区事件）已 collapsed：标记旧 block 全死并原地消隐 + rubble 回放
    let fallbackRefresh = false;
    const changedByBatch = new Map<any, Array<{ slot: number; tier: number }>>();
    const excludedBatches = new Set<any>();
    const addedByBatch = new Map<any, number[]>();
    const retiredBlocks = new Set<any>();
    const deadVerField = this.city as { __k7DeadVer?: number };
    const preVer = typeof deadVerField.__k7DeadVer === "number" ? deadVerField.__k7DeadVer >>> 0 : undefined;
    for (const key of keys) {
      const block = this.blockByKey.get(key);
      if (!block) continue;
      retiredBlocks.add(block);
      this.purgePendingForBlock(block);
      if (block.failed !== 0) block.failed = 0;
      let newlyDead = false;
      for (const part of block.parts ?? []) {
        if (!part) continue;
        if (!part.dead) newlyDead = true;
        part.dead = true;
      }
      if (newlyDead) this.bumpDeadVer(false);
      block.__k7DeadGen = (block.__k7DeadGen ?? 0) + 1;
      const unhandledTypes = new Set<string>();
      if (!this.hideBlockItemsInPlace(block, changedByBatch, unhandledTypes)) {
        this.retireFallbackRepacks += 1;
        this.markBlockBatchDirty(block, unhandledTypes.size > 0 ? unhandledTypes : undefined);
        fallbackRefresh = true;
        this.collectBatchRefs(block, unhandledTypes, excludedBatches);
      }
      this.collectNewDeadIds(block, addedByBatch);
      this.destroyedCells.add(key);
      this.ruinedKeys.add(key);
      this.removeRubbleForKey(key);
    }
    this.compactHiddenBatches(changedByBatch);
    this.syncBatchDeadSigs(changedByBatch, excludedBatches, addedByBatch, preVer, retiredBlocks);
    this.recomputeTotal();
    this.updateSignStatsFor(keys);
    if (fallbackRefresh) this.needsRefresh = true;
    for (const key of keys) this.ledgerDirtyKeys.add(key);
    this.syncLedger();
    for (const key of keys) {
      const fresh = resolveEntityState(this.ledger, this.seed, key);
      this.armRubbleReplay(key, fresh);
    }
    this.flushRubble();
    return keys.length;
  }

  private hasAnyLedgerProgress(block: any, pending: readonly any[], key: string): boolean {
    if (this.destroyedCells.has(key)) return true;
    if (Number.isFinite(block.failed)) return true;
    if ((block.lost ?? 0) > 0) return true;
    for (const entry of pending) {
      if (entry?.b === block && typeof entry.f === "number") return true;
    }
    const parts = block.parts ?? [];
    for (let i = 0; i < parts.length; i += 1) {
      const p = parts[i];
      if (!p) continue;
      if (p.dead) return true;
      if (typeof p.f === "number" && p.f !== 0 && !Number.isInteger(p.f)) return true;
    }
    return false;
  }

  private syncLedgerKeyInternal(key: string, pending: readonly any[]): number {
    if (!this.ledger || !this.city) return 0;
    this.ledgerKeysVisited += 1;
    const spec = this.specByKey.get(key);
    if (!spec || spec.park) return 0;
    const block = this.blockByKey.get(key);
    if (!block) return 0;
    const done = this.destroyedCells.has(key) || k7BlockDone(block, pending);
    if (!done && !this.hasAnyLedgerProgress(block, pending, key)) return 0;
    const snapshot = k7BlockProgressSnapshot(block, pending);
    const { deadParts, pendingFloors, partDamage, total } = snapshot;
    if (done) this.destroyedCells.add(key);
    const failedFinite = Number.isFinite(block.failed);
    const hasPartDamage = Object.keys(partDamage).length > 0;
    const hasLost = (block.lost ?? 0) > 0;
    if (!done && deadParts.length === 0 && !failedFinite && !hasLost && pendingFloors.length === 0 && !hasPartDamage) return 0;
    const maxHp = spec.big ? HP_BUILDING_BIG : HP_BUILDING;
    const sig = JSON.stringify({
      deadParts,
      pendingFloors,
      partDamage,
      failed: failedFinite ? block.failed : null,
      lost: block.lost ?? 0,
      done,
      maxHp,
      total,
    });
    if (this.progressSig.get(key) === sig) return 0;
    this.progressSig.set(key, sig);
    const patch = {
      deadParts,
      pendingFloors,
      partDamage,
      failed: failedFinite ? block.failed : undefined,
      lost: typeof block.lost === "number" ? block.lost : undefined,
      hp: done ? 0 : undefined,
      collapsed: done,
      stage: done ? ("destroyed" as const) : ("stressing" as const),
    };
    applyK7Progress(this.ledger, this.seed, key, patch);
    this.writes += 1;
    if (done) ledgerWriteBreakdown.final += 1;
    else ledgerWriteBreakdown.progress += 1;
    return 1;
  }

  hasLedgerDirty(key: string): boolean {
    return this.ledgerDirtyAll || this.ledgerDirtyKeys.has(key);
  }

  hasDirtyLedger(): boolean {
    return this.ledgerDirtyAll || this.ledgerDirtyKeys.size > 0;
  }

  markLedgerAllDirty(): void {
    this.ledgerDirtyAll = true;
  }

  syncLedgerKey(key: string): number {
    if (!this.ledger || !this.city) return 0;
    const pending = this.city.pending ?? [];
    if (this.ledgerDirtyAll) {
      this.ledgerDirtyAll = false;
      for (const activeKey of this.activeKeys) this.ledgerDirtyKeys.add(activeKey);
    }
    const wrote = this.syncLedgerKeyInternal(key, pending);
    this.ledgerDirtyKeys.delete(key);
    this.restoreCityCollapsed();
    return wrote;
  }

  syncLedgerDirty(): number {
    return this.syncLedger();
  }

  syncLedger(): number {
    if (!this.ledger || !this.city) return 0;
    this.syncLedgerCalls += 1;
    const pending = this.city.pending ?? [];
    let wrote = 0;
    if (this.ledgerDirtyAll) {
      this.ledgerDirtyAll = false;
      this.syncLedgerDirtyAllHits += 1;
      this.ledgerDirtyKeys.clear();
      for (const key of this.activeKeys) this.ledgerDirtyKeys.add(key);
    }
    for (const key of [...this.ledgerDirtyKeys]) {
      wrote += this.syncLedgerKeyInternal(key, pending);
      this.ledgerDirtyKeys.delete(key);
    }
    this.restoreCityCollapsed();
    return wrote;
  }

  tick(dt: number, cameraWorld: { x: number; y: number; z: number }): number {
    if (!this.city || !(dt > 0)) return 0;
    this.ensureFx();
    this.flushRubble();
    this.purgeStalePending();
    const where = { x: cameraWorld.x - this.originX, z: cameraWorld.z - this.originZ };
    let remaining = dt;
    const step = 1 / 60;
    let guard = 0;
    const fracturedKeys = new Set<string>();
    while (remaining > 1e-9 && guard < 400) {
      const sub = Math.min(step, remaining);
      const tCity = performance.now();
      this.city.tick(sub, where);
      this.cityTickMs += performance.now() - tCity;
      const fractured = this.city.fracturedThisTick as any[] | undefined;
      if (fractured && fractured.length > 0) {
        for (const b of fractured) {
          const k = this.blockKeys.get(b);
          if (k) fracturedKeys.add(k);
        }
      }
      const tFx = performance.now();
      this.fx?.tick?.(sub);
      this.fxTickMs += performance.now() - tFx;
      remaining -= sub;
      guard += 1;
    }
    let wrote = 0;
    const pendingLen = this.city.pending?.length ?? 0;
    if (this.ledgerDirty || pendingLen > 0 || fracturedKeys.size > 0) {
      for (const key of fracturedKeys) this.ledgerDirtyKeys.add(key);
      if (fracturedKeys.size > 0) this.updateSignStatsFor(fracturedKeys);
      const tRec = performance.now();
      this.reconcileDoneBlocks(fracturedKeys);
      this.reconcileMs += performance.now() - tRec;
      const tSync = performance.now();
      wrote = this.syncLedger();
      this.syncTickMs += performance.now() - tSync;
      this.ledgerDirty = (this.city.pending?.length ?? 0) > 0;
    }
    return wrote;
  }

  impactAtLocal(localCenter: { x: number; y: number; z: number }, d: number, vertical: number, info: unknown): number {
    if (!this.city) return 0;
    this.ledgerDirty = true;
    const hitBlocks = this.city.impact(
      new THREE.Vector3(localCenter.x, localCenter.y, localCenter.z),
      d,
      vertical,
      info,
    ) as any[];
    const affectedKeys = new Set<string>();
    for (const block of hitBlocks ?? []) {
      const key = this.blockKeys.get(block);
      if (!key) continue;
      affectedKeys.add(key);
      this.ledgerDirtyKeys.add(key);
    }
    this.reconcileDoneBlocks(affectedKeys);
    this.updateSignStatsFor(affectedKeys);
    return this.syncLedger();
  }

  stampLocal(localCenter: { x: number; z: number }, yaw: number, h: number, d: number, power: number, shoeShape: unknown): void {
    if (!this.fx || !this.city) return;
    this.fx.stamp(new THREE.Vector3(localCenter.x, 0, localCenter.z), yaw, h, d, power, false, "walk", shoeShape);
  }

  setLodView(view: K7LodView | null): void {
    this.lodView = view;
  }

  markLodDirty(): void {
    this.needsRefresh = true;
    this.dirtyAll = true;
  }

  markLodDirtyForKeys(keys: Iterable<string>): void {
    let added = false;
    for (const k of keys) {
      this.dirtyBlockKeys.add(k);
      added = true;
    }
    if (added) {
      this.needsRefresh = true;
      this.packTimeCap = true;
    }
  }

  lodPackStats(): {
    hostRepacks: number;
    hostUploads: number;
    hostUploadSlots: number;
    hostUploadRanges: number;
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
    skippedBatches: number;
    deferredBatchPacks: number;
    dirtyBlocks: number;
    liveBatchCount: number;
    syncLedgerCalls: number;
    syncLedgerDirtyAllHits: number;
    reconcileCalls: number;
    retireCalls: number;
    retireFallbackRepacks: number;
    retireInPlaceVisits: number;
    recomputeSignStatsCalls: number;
    refreshMeshesCalls: number;
    exitBlockRefreshCalls: number;
    packedByTier: number[];
    trisByTier: number[];
    visibleBlocksByTier: number[];
  } {
    return {
      hostRepacks: this.hostRepacks,
      hostUploads: this.hostUploads,
      hostUploadSlots: this.hostUploadSlots,
      hostUploadRanges: this.hostUploadRanges,
      packItemVisits: this.packItemVisits,
      hiddenRedirectVisits: this.hiddenRedirectVisits,
      lowDropped: this.lowDropped,
      lowLeaks: this.lowLeaks,
      blockBuilds: this.blockBuilds,
      blockCacheHits: this.blockCacheHits,
      removeItemVisits: this.removeItemVisits,
      compactPartsVisits: this.compactPartsVisits,
      batchPackCalls: this.batchPackCalls,
      dirtyBatchPacks: this.dirtyBatchPacks,
      incrementalBatchPacks: this.incrementalBatchPacks,
      incrementalPacksOnSkipFrame: this.incrementalPacksOnSkipFrame,
      priorityTypesMax: this.priorityTypesMax,
      priorityDeferSkip: this.priorityDeferSkip,
      priorityDeferBudget: this.priorityDeferBudget,
      priorityPacked: this.priorityPacked,
      fullBatchPacks: this.fullBatchPacks,
      nonAtlasFullBatchPacks: this.nonAtlasFullBatchPacks,
      nonAtlasStructuralFullBatchPacks: this.nonAtlasStructuralFullBatchPacks,
      nonAtlasLodOnlyFullBatchPacks: this.nonAtlasLodOnlyFullBatchPacks,
      atlasFullBatchPacks: this.atlasFullBatchPacks,
      incrementalPackItemVisits: this.incrementalPackItemVisits,
      fullPackItemVisits: this.fullPackItemVisits,
      incrementalVisitBound: this.incrementalVisitBound,
      lodBlocksSorts: this.lodBlocksSorts,
      blockCacheSize: GLOBAL_BLOCK_CACHE.size,
      blockCacheEvictions: GLOBAL_BLOCK_CACHE_EVICTIONS,
      skippedBatches: this.skippedBatches,
      deferredBatchPacks: this.deferredBatchPacks,
      dirtyBlocks: this.dirtyBlocks,
      liveBatchCount: this.liveBatchCount,
      syncLedgerCalls: this.syncLedgerCalls,
      syncLedgerDirtyAllHits: this.syncLedgerDirtyAllHits,
      reconcileCalls: this.reconcileCalls,
      retireCalls: this.retireCalls,
      retireFallbackRepacks: this.retireFallbackRepacks,
      retireInPlaceVisits: this.retireInPlaceVisits,
      recomputeSignStatsCalls: this.recomputeSignStatsCalls,
      refreshMeshesCalls: this.refreshMeshesCalls,
      exitBlockRefreshCalls: this.exitBlockRefreshCalls,
      packedByTier: [...this.packedByTierTotal],
      trisByTier: [...this.trisByTierTotal],
      visibleBlocksByTier: [...this.visibleBlocksByTier],
    };
  }

  refreshMeshes(limit = -1, packTimeMs = -1, skipFull = false, priorityKeys?: ReadonlyMap<string, number>): number {
    if (!this.city || !this.group) return 0;
    this.appendDirtyTypes ??= new Set<string>();
    this.inPlaceRemovedTypes ??= new Set<string>();
    this.pendingFlushTypes ??= new Set<string>();
    this.pendingFlushRemoved ??= new Set<any>();
    this.refreshMeshesCalls += 1;
    const flushLimit = limit < 0 ? -1 : Math.min(Math.max(0, limit), K7_FLUSH_TYPES_PER_FRAME);
    this.flushRemovedBlocks(flushLimit);
    const pendingFlush = this.pendingFlushTypes;
    const merge = mergeK7Batches(this.city);
    void merge;
    const liveKeys = new Set(Object.keys(this.city.batches ?? {}));
    this.liveBatchCount = liveKeys.size;
    let deadSweepBatches: any[] | null = null;
    for (const type of liveKeys) {
      const b = this.city.batches?.[type];
      if (b && (b as { __lodDeadNeedSweep?: boolean }).__lodDeadNeedSweep === true) {
        (deadSweepBatches ?? (deadSweepBatches = [])).push(b);
      }
    }
    if (deadSweepBatches) {
      const targets = new Map<any, Array<{ slot: number; tier: number }>>();
      for (const b of deadSweepBatches) targets.set(b, []);
      this.syncBatchDeadSigs(targets, undefined, undefined, -1);
      for (const type of liveKeys) {
        const b = this.city.batches?.[type];
        if (b && (b as { __lodDeadNeedSweep?: boolean }).__lodDeadNeedSweep === true) {
          this.enqueueDirtyBatchType(type, false);
        }
      }
    }
    this.enqueueSlotRevDirty();
    if (this.dirtyBlockKeys.size > 0) {
      for (const key of this.dirtyBlockKeys) {
        const b = this.blockByKey.get(key);
        if (!b) continue;
        const bi = b.__k7BatchItems as Record<string, any[]> | undefined;
        if (!bi) continue;
        for (const type of Object.keys(bi)) {
          if (!bi[type]?.length) continue;
          this.enqueueDirtyBatchType(type, false);
        }
      }
    }
    // limit=0 且仅有 pending flush 时不能退化成 dirtyAll 整 host 重打包：hasPendingFlush 也视为显式待办，
    // 下一帧（或本帧 flush 推进后 enqueueSlotRevDirty）再按 type 增量打包。
    const explicitDirty =
      this.dirtyAll || this.dirtyBatchTypes.size > 0 || this.dirtyBlockKeys.size > 0 || this.hasPendingFlush();
    if (!explicitDirty) this.dirtyAll = true;
    const dirtyTypes = this.dirtyBatchTypes;
    const dirtyOrder = this.dirtyBatchOrder;
    this.dirtyBlocks += this.dirtyBlockKeys.size;
    this.dirtyBlockKeys.clear();
    if (this.dirtyAll) {
      for (const type of liveKeys) {
        this.appendDirtyTypes.delete(type);
        this.fullDirtyTypes.add(type);
        if (!dirtyTypes.has(type)) {
          dirtyTypes.add(type);
          dirtyOrder.push(type);
        }
      }
      this.dirtyAll = false;
    }
    if (dirtyOrder.length > 0) {
      let write = 0;
      for (let i = 0; i < dirtyOrder.length; i += 1) {
        const type = dirtyOrder[i];
        if (!liveKeys.has(type)) {
          dirtyTypes.delete(type);
          this.fullDirtyTypes.delete(type);
          this.appendDirtyTypes.delete(type);
          continue;
        }
        dirtyOrder[write++] = type;
      }
      dirtyOrder.length = write;
    }
    let readyCount = dirtyOrder.length;
    if (pendingFlush.size > 0) {
      let writeReady = 0;
      for (let i = 0; i < dirtyOrder.length; i += 1) {
        const type = dirtyOrder[i];
        if (pendingFlush.has(type)) continue;
        dirtyOrder[writeReady++] = type;
      }
      readyCount = writeReady;
    }
    for (const [type, mesh] of [...this.batchMeshes.entries()]) {
      if (liveKeys.has(type)) continue;
      mesh.removeFromParent?.();
      mesh.dispose?.();
      mesh.instanceColor?.dispose?.();
      const idx = this.meshes.indexOf(mesh);
      if (idx >= 0) this.meshes.splice(idx, 1);
      this.batchMeshes.delete(type);
      this.slotRevApplied.delete(type);
    }
    const deadItems = collectDeadItemsCached(this.city, this.city.pending ?? []);
    if (this.lodBlocksDirty) {
      this.lodBlocks.length = 0;
      for (const key of this.activeKeys) {
        const block = this.blockByKey.get(key);
        if (block) this.lodBlocks.push(block);
      }
      this.lodBlocks.sort((a, b) => {
        const ka = String(a?.__k7Key ?? "");
        const kb = String(b?.__k7Key ?? "");
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
      this.lodBlocksDirty = false;
      this.lodBlocksSorts += 1;
    }
    const lod = this.lodView ? { ...this.lodView, blocks: this.lodBlocks } : null;
    let packedItems = 0;
    let fullItems = 0;
    let batchVisits = 0;
    let batchHiddenRedirects = 0;
    let batchLowDropped = 0;
    let batchLowLeaks = 0;
    let batchUploads = 0;
    let packedFull = 0;
    let packedIncremental = 0;
    let deferredNow = 0;
    const budget = limit < 0 ? Number.POSITIVE_INFINITY : limit;
    const packedByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
    const trisByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
    const accumulatePrev = (batch: any): void => {
      packedItems += batch?.__packedCount ?? 0;
      const prevPbt = batch?.__packedByTier;
      if (Array.isArray(prevPbt)) {
        for (let t = 0; t < K7_HOST_TIER_COUNT; t += 1) packedByTier[t] += prevPbt[t] ?? 0;
      }
      const prevTbt = batch?.__trisByTier;
      if (Array.isArray(prevTbt)) {
        for (let t = 0; t < K7_HOST_TIER_COUNT; t += 1) trisByTier[t] += prevTbt[t] ?? 0;
      }
    };
    for (const type of liveKeys) {
      const batch = this.city.batches?.[type];
      fullItems += batch?.items?.length ?? 0;
      this.batchPackCalls += 1;
      if (!dirtyTypes.has(type)) {
        this.skippedBatches += 1;
        accumulatePrev(batch);
      }
    }
    const packStart = performance.now();
    const effectiveTimeCap = this.packTimeCap ? packTimeMs : -1;
    let timeCapped = false;
    const deferredTypes: string[] = [];
    const priorityTypes = new Map<string, number>();
    if (priorityKeys && priorityKeys.size > 0) {
      for (const [key, queuedFrame] of priorityKeys) {
        const block = this.blockByKey.get(key);
        const bi = block?.__k7BatchItems as Record<string, any[]> | undefined;
        if (!bi) continue;
        for (const t of Object.keys(bi)) {
          if (!bi[t]?.length) continue;
          const prev = priorityTypes.get(t);
          if (prev === undefined || queuedFrame < prev) priorityTypes.set(t, queuedFrame);
        }
      }
    }
    if (priorityTypes.size > this.priorityTypesMax) this.priorityTypesMax = priorityTypes.size;
    let packOrder: string[] = dirtyOrder;
    if (priorityTypes.size > 0 && readyCount > 0) {
      const prio: string[] = [];
      const rest: string[] = [];
      for (let i = 0; i < readyCount; i += 1) {
        const t = dirtyOrder[i];
        if (priorityTypes.has(t)) prio.push(t);
        else rest.push(t);
      }
      prio.sort((a, b) => (priorityTypes.get(a) ?? 0) - (priorityTypes.get(b) ?? 0));
      packOrder = prio.concat(rest);
    }
    for (let oi = 0; oi < readyCount; oi += 1) {
      const type = packOrder[oi];
      const batch = this.city.batches?.[type];
      const isAtlas = ATLAS_TYPES.has(type);
      const slotRevNow = (batch?.__slotRev ?? 0) >>> 0;
      const hadFullFlag = this.fullDirtyTypes.has(type);
      const structuralDirty =
        hadFullFlag ||
        pendingFlush.has(type) ||
        !batch ||
        batch.__key !== type ||
        batch.__packRev !== slotRevNow ||
        batch.__synced !== (batch.items?.length ?? 0) ||
        !Array.isArray(batch.__visibleItems) ||
        batch.__lodBlockState === undefined ||
        !Array.isArray(batch.__packedByTier) ||
        !Array.isArray(batch.__trisByTier) ||
        batch.__lodLowDroppedByBlock === undefined;
      const canAppend =
        this.appendDirtyTypes.has(type) &&
        !pendingFlush.has(type) &&
        !hadFullFlag &&
        !!batch &&
        batch.__key === type &&
        batch.__packRev === slotRevNow &&
        Array.isArray(batch.__visibleItems) &&
        batch.__lodBlockState !== undefined &&
        Array.isArray(batch.__packedByTier) &&
        Array.isArray(batch.__trisByTier) &&
        batch.__lodLowDroppedByBlock !== undefined;
      const incrementalEligible = !structuralDirty || canAppend;
      if (structuralDirty && !isAtlas && !canAppend) {
        const g: any = {};
        const d = g.__k7FullSrc && typeof g.__k7FullSrc === "object" ? g.__k7FullSrc : (g.__k7FullSrc = { reasons: {}, types: {} });
        if (!d.reasons) d.reasons = {};
        if (!d.types) d.types = {};
        const bits: string[] = [];
        if (!this.appendDirtyTypes.has(type)) bits.push("noApp");
        if (!batch) bits.push("noBatch");
        else {
          if (batch.__key !== type) bits.push("key");
          if (batch.__packRev !== slotRevNow) bits.push("rev");
        }
        if (this.fullDirtyTypes.has(type)) bits.push("fullFlag");
        if (this.pendingFlushTypes.has(type)) bits.push("pending");
        if (batch && !Array.isArray(batch.__visibleItems)) bits.push("visible");
        if (batch && batch.__lodBlockState === undefined) bits.push("state");
        if (batch && !Array.isArray(batch.__packedByTier)) bits.push("tier");
        if (batch && !Array.isArray(batch.__trisByTier)) bits.push("tris");
        if (batch && batch.__lodLowDroppedByBlock === undefined) bits.push("lowDropped");
        const reason = bits.length > 0 ? bits.join("+") : "other";
        d.reasons[reason] = (d.reasons[reason] ?? 0) + 1;
        d.types[type] = (d.types[type] ?? 0) + 1;
      }
      if ((skipFull && !(incrementalEligible && priorityTypes.has(type))) || (!incrementalEligible && packedFull >= budget)) {
        if (priorityTypes.has(type)) {
          if (skipFull) this.priorityDeferSkip += 1;
          else this.priorityDeferBudget += 1;
        }
        deferredTypes.push(type);
        continue;
      }
      if (!timeCapped && packedFull + packedIncremental > 0 && effectiveTimeCap >= 0) {
        if (performance.now() - packStart > effectiveTimeCap) timeCapped = true;
      }
      if (timeCapped) {
        if (priorityTypes.has(type)) this.priorityDeferBudget += 1;
        deferredTypes.push(type);
        continue;
      }
      if (incrementalEligible) packedIncremental += 1;
      else {
        packedFull += 1;
        if (priorityTypes.has(type)) this.priorityPacked += 1;
      }
      dirtyTypes.delete(type);
      this.fullDirtyTypes.delete(type);
      this.appendDirtyTypes.delete(type);
      const lodForType = incrementalEligible && lod ? { ...lod, incremental: true, appendOnly: canAppend } : lod;
      const res: K7PackResult | null = packBatchMesh(
        this.city,
        this.group,
        type,
        this.ownedGeometries,
        deadItems,
        lodForType,
      );
      if (!res) {
        this.fullBatchPacks += 1;
        this.dirtyBatchPacks += 1;
        if (isAtlas) this.atlasFullBatchPacks += 1;
        else {
          this.nonAtlasFullBatchPacks += 1;
          if (structuralDirty) this.nonAtlasStructuralFullBatchPacks += 1;
          else this.nonAtlasLodOnlyFullBatchPacks += 1;
        }
        continue;
      }
      if (res.incremental) {
        this.incrementalBatchPacks += 1;
        if (skipFull) this.incrementalPacksOnSkipFrame += 1;
        this.incrementalPackItemVisits += res.visits;
        this.incrementalVisitBound += res.visitBound;
      } else {
        this.fullBatchPacks += 1;
        this.dirtyBatchPacks += 1;
        this.fullPackItemVisits += res.visits;
        if (isAtlas) this.atlasFullBatchPacks += 1;
        else {
          this.nonAtlasFullBatchPacks += 1;
          if (structuralDirty) this.nonAtlasStructuralFullBatchPacks += 1;
          else this.nonAtlasLodOnlyFullBatchPacks += 1;
        }
      }
      this.slotRevApplied.set(type, (this.city.batches?.[type]?.__slotRev ?? 0) >>> 0);
      packedItems += res.packed;
      batchVisits += res.visits;
      batchHiddenRedirects += res.hiddenRedirects;
      batchLowDropped += res.lowDropped;
      batchLowLeaks += res.lowLeaks;
      if (res.uploaded) batchUploads += 1;
      for (let t = 0; t < K7_HOST_TIER_COUNT; t += 1) {
        packedByTier[t] += res.packedByTier[t] ?? 0;
        trisByTier[t] += res.trisByTier[t] ?? 0;
      }
      if (res.replaced) {
        const idx = this.meshes.indexOf(res.replaced);
        if (idx >= 0) this.meshes.splice(idx, 1);
      }
      if (!this.meshes.includes(res.mesh)) {
        res.mesh.visible = true;
        this.meshes.push(res.mesh);
      }
      this.batchMeshes.set(type, res.mesh);
    }
    for (let i = readyCount; i < dirtyOrder.length; i += 1) deferredTypes.push(dirtyOrder[i]);
    if (deferredTypes.length > 0) {
      dirtyOrder.length = 0;
      for (let i = 0; i < deferredTypes.length; i += 1) dirtyOrder.push(deferredTypes[i]);
      deferredNow = deferredTypes.length;
      this.deferredBatchPacks += deferredNow;
      for (let i = 0; i < dirtyOrder.length; i += 1) {
        accumulatePrev(this.city.batches?.[dirtyOrder[i]]);
      }
    } else {
      dirtyOrder.length = 0;
      dirtyTypes.clear();
      this.fullDirtyTypes.clear();
    }
    // hostRepacks 口径：本帧该 host 至少实际 pack 了一次 batch（full 或 incremental）记 1，按 host-帧 计（非按 batch 次数）；仅 packBatchMesh 返回非 null 的 type 计入 packedFull/packedIncremental
    if (packedFull + packedIncremental > 0) this.hostRepacks += 1;
    this.packItemVisits += batchVisits;
    this.hiddenRedirectVisits += batchHiddenRedirects;
    this.lowDropped += batchLowDropped;
    this.lowLeaks += batchLowLeaks;
    this.hostUploads += batchUploads;
    this.packedByTierTotal = packedByTier;
    this.trisByTierTotal = trisByTier;
    const visibleBlocksByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
    if (this.lodView) {
      for (const key of this.activeKeys) {
        const block = this.blockByKey.get(key);
        if (!block) continue;
        const id = block.__k7LodId as number;
        if (!this.lodView.visibleOf(id)) continue;
        const tier = this.lodView.tierOf(id);
        if (tier >= 0 && tier < K7_HOST_TIER_COUNT) visibleBlocksByTier[tier] += 1;
      }
    }
    this.visibleBlocksByTier = visibleBlocksByTier;
    let triangles = 0;
    let instances = 0;
    for (const mesh of this.meshes) {
      const geo = mesh?.geometry;
      const pos = geo?.attributes?.position;
      const idx = geo?.index;
      const verts = idx?.count ?? pos?.count ?? 0;
      const count = typeof mesh?.count === "number" ? mesh.count : 0;
      instances += count;
      triangles += Math.floor(verts / 3) * count;
    }
    this.summaryTriangles = triangles;
    this.summaryInstances = instances;
    this.packedItems = packedItems;
    this.fullItemsCount = fullItems;
    if (!this.hasPendingDirty()) this.packTimeCap = false;
    return packedFull;
  }

  drawDamageLayers(cameraWorld: { x: number; y: number; z: number }): void {
    if (!this.city) return;
    const cam = { x: cameraWorld.x - this.originX, y: cameraWorld.y, z: cameraWorld.z - this.originZ };
    this.city.edges?.draw?.(cam, cam);
    this.fx?.rubble?.draw?.();
  }

  setRubbleLimit(limit: number, intensity?: number): void {
    this.rubbleLimit = limit === 0 ? 0 : normalizeRubbleLimit(limit, this.rubbleLimit);
    this.rubbleIntensity = normalizeRubbleIntensity(intensity, this.rubbleIntensity);
    const rubble = this.fx?.rubble;
    if (!rubble) return;
    rubble.liveLimit = this.rubbleLimit;
    rubble.intensity = this.rubbleIntensity;
  }

  debrisCount(): number {
    return this.fx?.rubble?.live?.length ?? 0;
  }

  rubbleLiveForKey(key: string): number {
    const live = Array.isArray(this.fx?.rubble?.live) ? this.fx.rubble.live : [];
    return live.filter((p: any) => p && p.__k7Key === key).length;
  }

  blockSerialOf(key: string): number | null {
    const block = this.blockByKey.get(key);
    return block && typeof block.__k7Serial === "number" ? block.__k7Serial : null;
  }

  hostRubbleResidueForKey(key: string): { live: number; mounds: number; solid: number } {
    const residue = this.fx?.rubble?.residueForKey?.(key);
    if (residue) return { live: residue.live, mounds: residue.mounds, solid: residue.solid };
    return { live: this.rubbleLiveForKey(key), mounds: 0, solid: 0 };
  }

  blockPackedInfo(key: string): Record<string, unknown> | null {
    if (!this.blockByKey.has(key)) return null;
    return { packedTier: this.packedTierOf(key), pendingDirty: this.pendingDirtyForBlock(key) };
  }

  blockInfo(key: string): Record<string, unknown> | null {
    const spec = this.specByKey.get(key);
    if (!spec) return null;
    const block = this.blockByKey.get(key);
    const parts: Array<{ dead?: boolean }> = block?.parts ?? [];
    let partsDead = 0;
    for (const p of parts) if (p && p.dead) partsDead += 1;
    const residue = this.hostRubbleResidueForKey(key);
    return {
      key,
      hasBlock: !!block,
      park: spec.park === true,
      blockPark: block ? block.park === true : null,
      active: this.activeKeys.has(key),
      destroyed: this.destroyedCells.has(key),
      failed: block && typeof block.failed === "number" ? (Number.isFinite(block.failed) ? block.failed : -1) : null,
      partsTotal: parts.length,
      partsDead,
      partsAlive: parts.length - partsDead,
      layers: block?.layers?.length ?? 0,
      rubbleLive: this.rubbleLiveForKey(key),
      rubbleMound: residue.mounds > 0,
      rubbleResidue: residue,
    };
  }

  stats(): HostBlockStats {
    if (!this.city) return { ...EMPTY_STATS };
    const deadVerField = this.city as { __k7DeadVer?: number };
    const deadVer =
      typeof deadVerField.__k7DeadVer === "number" ? deadVerField.__k7DeadVer >>> 0 : -1;
    const cache = deadVer >= 0 ? this.damageStatsCache : undefined;
    let partsTotal = 0;
    let partsDead = 0;
    let k7AliveBlocks = 0;
    let failedBlocks = 0;
    let failedZeroBlocks = 0;
    let aliveLoadBearing = 0;
    for (const key of this.activeKeys) {
      const b = this.blockByKey.get(key);
      if (!b || b.park) continue;
      if (!this.destroyedCells.has(key)) k7AliveBlocks += 1;
      const partsRef = b.parts;
      const partsLen = partsRef?.length ?? 0;
      const blockGen =
        typeof (b as { __k7DeadGen?: number }).__k7DeadGen === "number"
          ? (b as { __k7DeadGen: number }).__k7DeadGen >>> 0
          : undefined;
      const cached = cache?.get(b);
      let total: number;
      let dead: number;
      let alive = 0;
      if (
        cached &&
        cached.failed === b.failed &&
        cached.parts === partsRef &&
        cached.len === partsLen &&
        (blockGen !== undefined ? cached.gen === blockGen : cached.gen === undefined && cached.ver === deadVer)
      ) {
        total = cached.total;
        dead = cached.dead;
        alive = cached.aliveLoadBearing;
      } else {
        const st = damageStats(b);
        total = st.total;
        dead = st.dead;
        if (Number.isFinite(b.failed)) {
          // branch-justification: ①承重构件 kind（wall/slab）逐字对齐 vendor K7 结构判定；②冻结 vendor 字面量
          alive = (partsRef || []).filter(
            (p: { dead?: boolean; kind?: string } | null) =>
              p && !p.dead && typeof p.kind === "string" && SHELL_PART_KINDS.has(p.kind),
          ).length;
        }
        if (cache) {
          cache.set(b, {
            ver: deadVer,
            gen: blockGen,
            failed: b.failed,
            parts: partsRef,
            len: partsLen,
            total,
            dead,
            aliveLoadBearing: alive,
          });
        }
      }
      partsTotal += total;
      partsDead += dead;
      if (b.failed === 0) failedZeroBlocks += 1;
      if (Number.isFinite(b.failed)) {
        failedBlocks += 1;
        aliveLoadBearing += alive;
      }
    }
    const k7Blocks = this.activeKeys.size;
    return {
      k7Blocks,
      k7BuildingBlocks: k7Blocks,
      k7AliveBlocks,
      k7NonBuildingBlocks: 0,
      partsTotal,
      partsDead,
      pending: this.city.pending?.length ?? 0,
      collapsed: this.city.collapsed ?? 0,
      destroyedCells: this.destroyedCells.size,
      failedBlocks,
      failedZeroBlocks,
      aliveLoadBearing,
      incrementalBatchPacks: this.incrementalBatchPacks,
      incrementalPacksOnSkipFrame: this.incrementalPacksOnSkipFrame,
      priorityTypesMax: this.priorityTypesMax,
      priorityDeferSkip: this.priorityDeferSkip,
      priorityDeferBudget: this.priorityDeferBudget,
      priorityPacked: this.priorityPacked,
      fullBatchPacks: this.fullBatchPacks,
      nonAtlasFullBatchPacks: this.nonAtlasFullBatchPacks,
      nonAtlasStructuralFullBatchPacks: this.nonAtlasStructuralFullBatchPacks,
      nonAtlasLodOnlyFullBatchPacks: this.nonAtlasLodOnlyFullBatchPacks,
      atlasFullBatchPacks: this.atlasFullBatchPacks,
      incrementalPackItemVisits: this.incrementalPackItemVisits,
      fullPackItemVisits: this.fullPackItemVisits,
      incrementalVisitBound: this.incrementalVisitBound,
      lodBlocksSorts: this.lodBlocksSorts,
    };
  }

  batchCapacityStats(): { sum: number; max: number; maxType: string; count: number; counts: number; matrixFloats: number; colorFloats: number } {
    let sum = 0;
    let max = 0;
    let maxType = "";
    let count = 0;
    let counts = 0;
    let matrixFloats = 0;
    let colorFloats = 0;
    for (const [key, batch] of Object.entries<any>(this.city?.batches ?? {})) {
      const mesh = batch?.mesh;
      const cap = typeof mesh?.__capacity === "number" ? mesh.__capacity : 0;
      sum += cap;
      counts += typeof mesh?.count === "number" ? mesh.count : 0;
      matrixFloats += mesh?.instanceMatrix?.array?.length ?? 0;
      colorFloats += mesh?.instanceColor?.array?.length ?? 0;
      if (cap > 0) count += 1;
      if (cap > max) {
        max = cap;
        maxType = typeof batch?.type === "string" ? batch.type : key;
      }
    }
    return { sum, max, maxType, count, counts, matrixFloats, colorFloats };
  }

  renderInfo(): {
    triangles: number;
    meshes: number;
    visibleMeshes: number;
    instances: number;
    byType: Record<string, any>;
    packedByTier: number[];
    trisByTier: number[];
  } {
    let triangles = 0;
    let instances = 0;
    const byType: Record<string, any> = {};
    for (const mesh of this.meshes) {
      const geo = mesh?.geometry;
      const pos = geo?.attributes?.position;
      const idx = geo?.index;
      const verts = idx?.count ?? pos?.count ?? 0;
      const trisPerInst = Math.floor(verts / 3);
      const count = typeof mesh?.count === "number" ? mesh.count : 0;
      instances += count;
      const tris = trisPerInst * count;
      triangles += tris;
      const key = String(mesh?.name ?? "unknown");
      const entry = byType[key];
      if (entry) {
        entry.count += count;
        entry.tris += tris;
      } else {
        byType[key] = { count, trisPerInst, tris };
      }
    }
    return {
      triangles,
      meshes: this.meshes.length,
      visibleMeshes: this.meshes.filter((m: any) => m.visible).length,
      instances,
      byType,
      packedByTier: [...this.packedByTierTotal],
      trisByTier: [...this.trisByTierTotal],
    };
  }

  signInfo(): { retailDerived: boolean; signParts: number; signColorHex: string } {
    let retailDerived = false;
    for (const key of this.activeKeys) {
      const spec = this.specByKey.get(key);
      if (spec && (spec.retail || spec.kind.toLowerCase() === "o")) {
        retailDerived = true;
        break;
      }
    }
    return { retailDerived, signParts: this.signPartTotal, signColorHex: this.signColorHexValue };
  }

  /** 取 vendor parts（供 layer.signInfo 聚合 signStats；保留 vendor sign 口径）。 */
  vendorParts(): unknown[] {
    return this.city?.parts ?? [];
  }

  activeBlocksSpecs(): WindowBlock[] {
    return [...this.specByKey.values()];
  }

  summary(): K7HostSummary {
    return {
      tx: this.tx,
      tz: this.tz,
      originX: this.originX,
      originZ: this.originZ,
      activeBlocks: this.activeKeys.size,
      rubbleLive: this.fx?.rubble?.live?.length ?? 0,
      rubbleLimit: this.fx?.rubble?.liveLimit ?? this.rubbleLimit,
      triangles: this.summaryTriangles,
      instances: this.summaryInstances,
      packedItems: this.packedItems,
      fullItems: this.fullItemsCount,
      packedByTier: [...this.packedByTierTotal],
      trisByTier: [...this.trisByTierTotal],
      rubbleReady: this.rubbleReady,
      cityTickMs: Math.round(this.cityTickMs * 100) / 100,
      fxTickMs: Math.round(this.fxTickMs * 100) / 100,
      syncTickMs: Math.round(this.syncTickMs * 100) / 100,
      reconcileMs: Math.round(this.reconcileMs * 100) / 100,
    };
  }

  dispose(): void {
    if (this.fxHost) {
      this.fxDisposeStats = disposeFxHost(this.fxHost, this.fx);
      this.fxHost = null;
    } else if (this.fx) {
      try {
        this.fx.clear?.();
      } catch {
        /* best effort */
      }
    }
    this.fx = null;
    const sharedMats = this.sharedAssets
      ? new Set<unknown>(Object.values(this.sharedAssets.mats ?? {}))
      : null;
    if (this.city) {
      if (!sharedMats) {
        const seenMat = new Set<unknown>();
        for (const mat of Object.values<any>(this.city.mats ?? {})) disposeMaterial(mat, seenMat);
      }
      for (const batch of Object.values<any>(this.city.batches ?? {})) {
        const geo = batch?.geometry ?? batch?.mesh?.geometry;
        geo?.dispose?.();
        if (Array.isArray(batch?.items)) {
          for (const it of batch.items) {
            if (it && it.b === batch) it.b = null;
          }
          batch.items.length = 0;
        }
        batch.__visibleItems = null;
        batch.mesh = null;
      }
      const batches = this.city.edges?.batches;
      if (batches instanceof Map) {
        for (const batch of batches.values()) {
          batch.mesh?.removeFromParent?.();
          batch.mesh?.dispose?.();
          batch.geometry?.dispose?.();
        }
        batches.clear();
      }
      this.city.edges?.material?.dispose?.();
      this.city.fx = null;
      this.city = null;
    }
    if (this.genTextures) {
      this.genTextures.ash?.dispose?.();
      for (const tex of Object.values<any>(this.genTextures.neon ?? {})) tex?.dispose?.();
      this.genTextures = null;
    }
    for (const mesh of this.meshes) {
      mesh.removeFromParent?.();
      mesh.dispose?.();
      mesh.instanceColor?.dispose?.();
    }
    this.meshes = [];
    this.batchMeshes.clear();
    this.slotRevApplied.clear();
    for (const geo of this.ownedGeometries) (geo as { dispose?: () => void }).dispose?.();
    this.ownedGeometries = new Set();
    if (this.group) {
      disposeObjectTree(this.group, sharedMats);
      this.scene.remove(this.group);
      this.group = null;
    }
    this.sharedAssets = null;
    this.lodView = null;
    this.lodBlocks.length = 0;
    this.activeKeys.clear();
    this.destroyedCells.clear();
    this.blockByKey.clear();
    this.specByKey.clear();
    this.blockKeys.clear();
    this.ruinedKeys.clear();
    this.liveBatchCount = 0;
    this.dirtyBatchOrder.length = 0;
    this.dirtyBatchTypes.clear();
    this.fullDirtyTypes.clear();
    this.appendDirtyTypes?.clear();
    this.inPlaceRemovedTypes?.clear();
    this.lodBlocksDirty = true;
    this.progressSig.clear();
    this.rubbleReplayKeys.clear();
    this.pendingRubbleKeys.clear();
    this.playedRubbleSig.clear();
    this.pendingRemovedBlocks = [];
    this.pendingFlushRemoved.clear();
    this.pendingFlushTypes.clear();
    this.tombstoneCount = 0;
    this.compactJob = null;
    this.compactRequested = false;
    this.compactJobRetireCalls = -1;
    this.ledgerDirtyKeys.clear();
    this.ledgerDirtyAll = false;
    this.signPartTotal = 0;
    this.signColorHexValue = "none";
    this.signColorKey = null;
    this.packTimeCap = false;
    this.idleFrames = 0;
  }
}
