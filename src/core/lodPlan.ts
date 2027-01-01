// LOD 5 档纯逻辑：屏幕占比驱动（camera 分支，screenArea 阈值）/ 距离驱动（非 camera 分支）/ 迟滞 / 权重 / typed-array 候选池 / 256m sector 网格 / 单焦点增量 syncReach / 960k 最远优先降档仅 perfTriBudget 显式启用（性能测试专用）/ diff。
import { BLOCK_FOOTPRINT, FLOOR_H, FLOORS_MAX } from "../gen/layout";
import { WORLD_HALF, WORLD_SIZE } from "./worldCoords";
import { forEachBuildingInRect, getWorldData, type WorldBuildingRecord, type WorldData } from "./worldData";

export type LodRepresentation = "k7" | "k7-low" | "k7-lite" | "k7-mini" | "aggregate-box";

export interface LodBand {
  radiusM: number;
  hystM: number;
  refDistanceM: number;
  refHystM: number;
  triTarget: number;
  representation: LodRepresentation;
}

export function areaSideOf(w: number, h: number, d: number): number {
  return Math.sqrt((w * h + h * d + d * w) / 2);
}

export const BASE_AREA_SIDE = areaSideOf(BLOCK_FOOTPRINT, FLOOR_H * 5, BLOCK_FOOTPRINT);
const LOD_REF_SCALE = 3 / BASE_AREA_SIDE;

// R1：5 档表（基准楼 f4 areaSide=22.0454 落 150/300/600/1000/3256m；refDistanceM/refHystM 为 areaSide=3 基准）。
export const L3_LOD_BANDS: readonly LodBand[] = [
  { radiusM: 150, hystM: 24, refDistanceM: 150 * LOD_REF_SCALE, refHystM: 24 * LOD_REF_SCALE, triTarget: 10000, representation: "k7" },
  { radiusM: 300, hystM: 40, refDistanceM: 300 * LOD_REF_SCALE, refHystM: 40 * LOD_REF_SCALE, triTarget: 5000, representation: "k7-low" },
  { radiusM: 600, hystM: 60, refDistanceM: 600 * LOD_REF_SCALE, refHystM: 60 * LOD_REF_SCALE, triTarget: 2500, representation: "k7-lite" },
  { radiusM: 1000, hystM: 96, refDistanceM: 1000 * LOD_REF_SCALE, refHystM: 96 * LOD_REF_SCALE, triTarget: 1000, representation: "k7-mini" },
  { radiusM: 3256, hystM: 256, refDistanceM: 3256 * LOD_REF_SCALE, refHystM: 256 * LOD_REF_SCALE, triTarget: 12, representation: "aggregate-box" },
] as const;

export const L3_LOD_OFF = L3_LOD_BANDS.length;
export const L3_LOD_NONE = -1;
export const LOD_MOVE_EPS = 4;
export const LOD_TELEPORT_EPS = 64;
export const LOD_INCUMBENT_MARGIN_M = 256;
export const L3_LOD_MAX_REACH = 4532;
/** IK 焦点前向射线近水平阈值（dir.y >= 此值回退相机地面投影；远大于除零阈值，避免 t 暴涨/抖动）。 */
export const L3_FOCUS_RAY_MIN_DIR_Y = -0.05;

/** IK 模式焦点：前向与地面 y=0 交点；近水平/抬头回退相机投影，交点距离上限 clamp 到 LOD 最大可达半径。 */
export function l3RayGroundFocus(
  camX: number,
  camY: number,
  camZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
): { focusX: number; focusZ: number } {
  // branch-justification: 相机前向近水平/抬头时与地面 y=0 无有效交点（或交点极远），按阈值回退相机地面投影避免除零与焦点抖跳
  if (dirY >= L3_FOCUS_RAY_MIN_DIR_Y) {
    return { focusX: camX, focusZ: camZ };
  }
  const t = Math.min(-camY / dirY, L3_LOD_MAX_REACH);
  return { focusX: camX + dirX * t, focusZ: camZ + dirZ * t };
}
export const LOD_SECTOR_METERS = 256;
export const LOD_SECTORS_PER_SIDE = WORLD_SIZE / LOD_SECTOR_METERS;
export const LOD_CANDIDATE_HALF = 9.5;
export const LOD_CELL_MAX_Y = (FLOORS_MAX + 1) * FLOOR_H + 3.5;
export const L3_LOD_TOTAL_TRI_BUDGET = 1_000_000;
export const L3_LOD_OVERHEAD_BUDGET = 40_000;
export const L3_LOD_SELECT_TRI_BUDGET = L3_LOD_TOTAL_TRI_BUDGET - L3_LOD_OVERHEAD_BUDGET;
export const L3_LOD_INITIAL_CAPACITY = 16384;
export const L3_LOD_MAX_CAPACITY = 65536;
export const L3_LOD_MAX_SELECTED = L3_LOD_MAX_CAPACITY;
export const L3_LOD_DIFF_CAPACITY = 65536;
export const L3_LOD_MAX_CELLS = 37 * 37;

// R1/B 校准（seed=20261217，bay/sakura/neon × floors 1..11 采样 K=10/组 310 栋 + P0 1500m 圆盘全量 1024 栋，
// 合并逐层 max ×1.1 ceil；f11 归并到 f10；index=floors）：
export const LOD_WEIGHT_BY_FLOORS_T0: readonly number[] = [6389, 6389, 12325, 18617, 24267, 27692, 34241, 39079, 47406, 30596, 33423];
export const LOD_WEIGHT_BY_FLOORS_T1: readonly number[] = [3224, 3224, 6851, 10677, 11522, 11157, 12200, 13374, 14263, 7938, 8814];
export const LOD_WEIGHT_BY_FLOORS_T2: readonly number[] = [1992, 1992, 3001, 4264, 5527, 6746, 8009, 9381, 10578, 5027, 5525];
export const LOD_WEIGHT_BY_FLOORS_T3: readonly number[] = [1948, 1948, 2905, 3961, 5016, 6172, 7360, 8547, 9075, 4367, 4851];

const LOD_TRI_TARGET_BY_REP = new Map<LodRepresentation, number>();
for (const band of L3_LOD_BANDS) LOD_TRI_TARGET_BY_REP.set(band.representation, band.triTarget);

function weightByFloors(arr: readonly number[], floors: number): number {
  const f = floors < 1 ? 1 : floors > 10 ? 10 : floors;
  return arr[f] ?? 0;
}

export function k7TierTriWeightOf(rep: LodRepresentation, floors: number): number {
  if (rep === "k7") return weightByFloors(LOD_WEIGHT_BY_FLOORS_T0, floors);
  if (rep === "k7-low") return weightByFloors(LOD_WEIGHT_BY_FLOORS_T1, floors);
  if (rep === "k7-lite") return weightByFloors(LOD_WEIGHT_BY_FLOORS_T2, floors);
  if (rep === "k7-mini") return weightByFloors(LOD_WEIGHT_BY_FLOORS_T3, floors);
  return LOD_TRI_TARGET_BY_REP.get(rep) ?? 0;
}

export function tierTriWeightOf(tier: number, floors: number): number {
  if (tier < 0 || tier >= L3_LOD_BANDS.length) return 0;
  return k7TierTriWeightOf(L3_LOD_BANDS[tier].representation, floors);
}

export function tierForDistance(
  d: number,
  prevTier: number,
  bands: readonly LodBand[] = L3_LOD_BANDS,
  areaSide: number = BASE_AREA_SIDE,
): number {
  const scale = areaSide / BASE_AREA_SIDE;
  for (let i = 0; i < bands.length; i += 1) {
    const band = bands[i];
    const bound =
      prevTier === L3_LOD_NONE
        ? band.radiusM * scale
        : prevTier <= i
          ? (band.radiusM + band.hystM) * scale
          : (band.radiusM - band.hystM) * scale;
    if (d <= bound) return i;
  }
  return L3_LOD_OFF;
}

export function lodDistrictIndexOf(district: string): number {
  switch (district) {
    case "bay":
      return 0;
    case "sakura":
      return 1;
    case "neon":
      return 2;
    default:
      return 0;
  }
}

export function lodExtIdOf(worldCol: number, worldRow: number): number {
  return (worldCol << 12) | worldRow;
}

export function lodColOfExtId(extId: number): number {
  return extId >> 12;
}

export function lodRowOfExtId(extId: number): number {
  return extId & 0xfff;
}

export function lodSectorXOf(x: number): number {
  return Math.floor((x + WORLD_HALF) / LOD_SECTOR_METERS);
}

export function lodSectorZOf(z: number): number {
  return Math.floor((z + WORLD_HALF) / LOD_SECTOR_METERS);
}

export function lodSectorKeyOf(sx: number, sz: number): number {
  return sx * 4096 + sz;
}

export function lodCandidateMaxYOf(floors: number): number {
  return (floors + 1) * FLOOR_H + 3.5;
}

export interface LodSectorBuilding {
  key: string;
  worldCol: number;
  worldRow: number;
  x: number;
  z: number;
  floors: number;
  district: string;
}

export interface LodSectorSource {
  forEachBuilding(sx: number, sz: number, visit: (b: LodSectorBuilding) => void): void;
}

export function createWorldDataLodSource(data: WorldData = getWorldData()): LodSectorSource {
  const rect = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
  return {
    forEachBuilding(sx: number, sz: number, visit: (b: LodSectorBuilding) => void): void {
      const minX = sx * LOD_SECTOR_METERS - WORLD_HALF;
      const minZ = sz * LOD_SECTOR_METERS - WORLD_HALF;
      rect.minX = minX;
      rect.minZ = minZ;
      rect.maxX = minX + LOD_SECTOR_METERS;
      rect.maxZ = minZ + LOD_SECTOR_METERS;
      forEachBuildingInRect(data, rect, (rec: WorldBuildingRecord) => {
        if (lodSectorXOf(rec.x) !== sx || lodSectorZOf(rec.z) !== sz) return;
        visit(rec);
      });
    },
  };
}

export interface LodIndexStats {
  sectorVisits: number;
  sectorCacheBuilds: number;
  addedSectors: number;
  removedSectors: number;
  addedCandidates: number;
  removedCandidates: number;
  keysCreated: number;
  allocations: number;
  planVisits: number;
  sortComparisons: number;
}

export interface LodSyncResult {
  addedSectors: number;
  removedSectors: number;
  addedCandidates: number;
  removedCandidates: number;
  visitedSectors: number;
}

export interface LodSelectionOut {
  selectionVersion: number;
  changed: boolean;
  added: Int32Array;
  addedCount: number;
  removed: Int32Array;
  removedCount: number;
  changedTier: Int32Array;
  changedTierCount: number;
  selectedCount: number;
  selectedByTier: Int32Array;
  triUsedByTier: Int32Array;
  focusX: number;
  focusZ: number;
}

export function createLodSelectionOut(capacity: number = L3_LOD_DIFF_CAPACITY): LodSelectionOut {
  return {
    selectionVersion: 0,
    changed: false,
    added: new Int32Array(capacity),
    addedCount: 0,
    removed: new Int32Array(capacity),
    removedCount: 0,
    changedTier: new Int32Array(capacity),
    changedTierCount: 0,
    selectedCount: 0,
    selectedByTier: new Int32Array(L3_LOD_BANDS.length),
    triUsedByTier: new Int32Array(L3_LOD_BANDS.length),
    focusX: 0,
    focusZ: 0,
  };
}

let _sortDist: Float32Array = new Float32Array(0);
let _sortIncumbent: Uint8Array = new Uint8Array(0);
let _sortAssigned: Int8Array = new Int8Array(0);
let _sortComparisons = 0;

const _sortKeyF32 = new Float32Array(1);
const _sortKeyU32 = new Uint32Array(_sortKeyF32.buffer);

/** IEEE-754 float32 可排序位键：数值单调、-0=+0、NaN 置最大；dist/有效距离均有限。 */
function floatSortKey(d: number): number {
  if (Number.isNaN(d)) return 0xffffffff;
  if (d === 0) return 0x80000000;
  _sortKeyF32[0] = d;
  const bits = _sortKeyU32[0];
  return (bits & 0x80000000) !== 0 ? ~bits >>> 0 : (bits ^ 0x80000000) >>> 0;
}

function ensureSortScratch(capacity: number): void {
  if (_sortIncumbent.length >= capacity) return;
  _sortIncumbent = new Uint8Array(capacity);
  _sortAssigned = new Int8Array(capacity);
}

export class L3LodIndex {
  capacity = L3_LOD_INITIAL_CAPACITY;
  count = 0;
  boxData = new Float32Array(6 * L3_LOD_INITIAL_CAPACITY);
  pos = new Float32Array(2 * L3_LOD_INITIAL_CAPACITY);
  floors = new Uint8Array(L3_LOD_INITIAL_CAPACITY);
  district = new Uint8Array(L3_LOD_INITIAL_CAPACITY);
  tier = new Uint8Array(L3_LOD_INITIAL_CAPACITY).fill(L3_LOD_OFF);
  prevTier = new Int8Array(L3_LOD_INITIAL_CAPACITY);
  dist = new Float32Array(L3_LOD_INITIAL_CAPACITY);
  selectedMask = new Uint8Array(L3_LOD_INITIAL_CAPACITY);
  visibleMask = new Uint8Array(L3_LOD_INITIAL_CAPACITY);
  keys: string[] = new Array<string>(L3_LOD_INITIAL_CAPACITY).fill("");
  extToDense = new Map<number, number>();
  intToExt = new Int32Array(L3_LOD_INITIAL_CAPACITY);
  cellIds = new Map<number, number[]>();
  cellBoxData = new Float32Array(6 * L3_LOD_MAX_CELLS);
  order = new Int32Array(L3_LOD_INITIAL_CAPACITY);
  orderScratch = new Int32Array(L3_LOD_INITIAL_CAPACITY);
  radixCounts = new Uint32Array(256);
  pendingRemoved = new Int32Array(L3_LOD_INITIAL_CAPACITY);
  pendingRemovedCount = 0;
  cellMinSX = 0;
  cellMaxSX = -1;
  cellMinSZ = 0;
  cellMaxSZ = -1;
  cellSideX = 0;
  cellSideZ = 0;
  cellCount = 0;
  hasReach = false;
  readonly stats: LodIndexStats = {
    sectorVisits: 0,
    sectorCacheBuilds: 0,
    addedSectors: 0,
    removedSectors: 0,
    addedCandidates: 0,
    removedCandidates: 0,
    keysCreated: 0,
    allocations: 0,
    planVisits: 0,
    sortComparisons: 0,
  };
  readonly lastSync: LodSyncResult = {
    addedSectors: 0,
    removedSectors: 0,
    addedCandidates: 0,
    removedCandidates: 0,
    visitedSectors: 0,
  };
  readonly source: LodSectorSource;
  orderFilled = 0;
  lastDowngradeRounds = 0;

  constructor(source?: LodSectorSource) {
    if (source) {
      this.source = source;
    } else {
      this.source = createWorldDataLodSource(getWorldData());
    }
    this.prevTier.fill(L3_LOD_NONE);
    this.order.fill(-1);
  }

  private _ensureCapacity(need: number): void {
    if (need <= this.capacity) return;
    if (need > L3_LOD_MAX_CAPACITY) {
      throw new Error(`L3LodIndex capacity exceeded: need=${need}, max=${L3_LOD_MAX_CAPACITY}`);
    }
    let next = this.capacity;
    while (next < need) next *= 2;
    if (next > L3_LOD_MAX_CAPACITY) next = L3_LOD_MAX_CAPACITY;
    const oldCount = this.count;
    const copyF = (old: Float32Array, stride: number) => {
      const arr = new Float32Array(next * stride);
      arr.set(old.subarray(0, oldCount * stride));
      return arr;
    };
    const copyU8 = (old: Uint8Array) => {
      const arr = new Uint8Array(next);
      arr.set(old.subarray(0, oldCount));
      return arr;
    };
    const copyI8 = (old: Int8Array) => {
      const arr = new Int8Array(next);
      arr.set(old.subarray(0, oldCount));
      return arr;
    };
    this.boxData = copyF(this.boxData, 6);
    this.pos = copyF(this.pos, 2);
    this.floors = copyU8(this.floors);
    this.district = copyU8(this.district);
    const nextTier = copyU8(this.tier);
    if (oldCount < next) nextTier.fill(L3_LOD_OFF, oldCount);
    this.tier = nextTier;
    const nextPrev = copyI8(this.prevTier);
    if (oldCount < next) nextPrev.fill(L3_LOD_NONE, oldCount);
    this.prevTier = nextPrev;
    this.dist = copyF(this.dist, 1);
    this.selectedMask = copyU8(this.selectedMask);
    this.visibleMask = copyU8(this.visibleMask);
    const nextKeys = new Array<string>(next).fill("");
    for (let i = 0; i < oldCount; i += 1) nextKeys[i] = this.keys[i];
    this.keys = nextKeys;
    const nextIntToExt = new Int32Array(next);
    nextIntToExt.set(this.intToExt.subarray(0, oldCount));
    this.intToExt = nextIntToExt;
    const nextOrder = new Int32Array(next);
    nextOrder.fill(-1);
    this.order = nextOrder;
    this.orderScratch = new Int32Array(next);
    const nextPending = new Int32Array(next);
    nextPending.set(this.pendingRemoved.subarray(0, this.pendingRemovedCount));
    this.pendingRemoved = nextPending;
    this.capacity = next;
    this.stats.allocations += 1;
  }

  private _appendCandidate(b: LodSectorBuilding, sx: number, sz: number): boolean {
    const col = b.worldCol;
    const row = b.worldRow;
    if (col < 0 || col > 0xfff || row < 0 || row > 0xfff) return false;
    const extId = lodExtIdOf(col, row);
    if (this.extToDense.has(extId)) return false;
    this._ensureCapacity(this.count + 1);
    const dense = this.count;
    const x = b.x;
    const z = b.z;
    const floors = b.floors;
    const yMax = lodCandidateMaxYOf(floors);
    this.pos[2 * dense] = x;
    this.pos[2 * dense + 1] = z;
    const boxBase = dense * 6;
    this.boxData[boxBase] = x - LOD_CANDIDATE_HALF;
    this.boxData[boxBase + 1] = 0;
    this.boxData[boxBase + 2] = z - LOD_CANDIDATE_HALF;
    this.boxData[boxBase + 3] = x + LOD_CANDIDATE_HALF;
    this.boxData[boxBase + 4] = yMax;
    this.boxData[boxBase + 5] = z + LOD_CANDIDATE_HALF;
    this.floors[dense] = floors;
    this.district[dense] = lodDistrictIndexOf(b.district);
    this.tier[dense] = L3_LOD_OFF;
    this.prevTier[dense] = L3_LOD_NONE;
    this.dist[dense] = 0;
    this.selectedMask[dense] = 0;
    this.visibleMask[dense] = 0;
    this.keys[dense] = `b:${col},${row}`;
    this.intToExt[dense] = extId;
    this.extToDense.set(extId, dense);
    const sectorKey = lodSectorKeyOf(sx, sz);
    let list = this.cellIds.get(sectorKey);
    if (!list) {
      list = [];
      this.cellIds.set(sectorKey, list);
      this.stats.allocations += 1;
    }
    list.push(extId);
    this.count = dense + 1;
    this.stats.keysCreated += 1;
    this.stats.addedCandidates += 1;
    return true;
  }

  addSector(sx: number, sz: number): number {
    this.stats.sectorCacheBuilds += 1;
    const before = this.count;
    this.source.forEachBuilding(sx, sz, (b) => {
      this._appendCandidate(b, sx, sz);
    });
    return this.count - before;
  }

  private _removeDense(dense: number): number {
    const last = this.count - 1;
    const removedExt = this.intToExt[dense];
    const removedSelected = this.tier[dense] !== L3_LOD_OFF;
    if (removedSelected) {
      if (this.pendingRemovedCount >= this.pendingRemoved.length) {
        const grown = new Int32Array(this.pendingRemoved.length * 2);
        grown.set(this.pendingRemoved);
        this.pendingRemoved = grown;
        this.stats.allocations += 1;
      }
      this.pendingRemoved[this.pendingRemovedCount] = removedExt;
      this.pendingRemovedCount += 1;
    }
    if (dense !== last) {
      const movedExt = this.intToExt[last];
      this.pos[2 * dense] = this.pos[2 * last];
      this.pos[2 * dense + 1] = this.pos[2 * last + 1];
      this.boxData.copyWithin(dense * 6, last * 6, last * 6 + 6);
      this.floors[dense] = this.floors[last];
      this.district[dense] = this.district[last];
      this.tier[dense] = this.tier[last];
      this.prevTier[dense] = this.prevTier[last];
      this.dist[dense] = this.dist[last];
      this.selectedMask[dense] = this.selectedMask[last];
      this.visibleMask[dense] = this.visibleMask[last];
      this.keys[dense] = this.keys[last];
      this.intToExt[dense] = movedExt;
      this.extToDense.set(movedExt, dense);
    }
    this.extToDense.delete(removedExt);
    this.intToExt[last] = 0;
    this.keys[last] = "";
    this.tier[last] = L3_LOD_OFF;
    this.prevTier[last] = L3_LOD_NONE;
    this.selectedMask[last] = 0;
    this.visibleMask[last] = 0;
    this.dist[last] = 0;
    this.count = last;
    this.stats.removedCandidates += 1;
    return removedExt;
  }

  swapRemove(dense: number): number {
    if (dense < 0 || dense >= this.count) return -1;
    const extId = this.intToExt[dense];
    const sx = lodSectorXOf(this.pos[2 * dense]);
    const sz = lodSectorZOf(this.pos[2 * dense + 1]);
    const list = this.cellIds.get(lodSectorKeyOf(sx, sz));
    if (list) {
      for (let i = 0; i < list.length; i += 1) {
        if (list[i] === extId) {
          list[i] = list[list.length - 1];
          list.pop();
          break;
        }
      }
    }
    return this._removeDense(dense);
  }

  removeSector(sx: number, sz: number): number {
    const sectorKey = lodSectorKeyOf(sx, sz);
    const list = this.cellIds.get(sectorKey);
    if (!list) return 0;
    this.cellIds.delete(sectorKey);
    const before = this.count;
    for (let i = 0; i < list.length; i += 1) {
      const extId = list[i];
      const dense = this.extToDense.get(extId);
      if (dense === undefined) continue;
      this._removeDense(dense);
    }
    return before - this.count;
  }

  private _addSectorRect(minSX: number, maxSX: number, minSZ: number, maxSZ: number): number {
    let added = 0;
    for (let sz = minSZ; sz <= maxSZ; sz += 1) {
      for (let sx = minSX; sx <= maxSX; sx += 1) {
        added += this.addSector(sx, sz);
        this.stats.sectorVisits += 1;
      }
    }
    return added;
  }

  private _removeSectorRect(minSX: number, maxSX: number, minSZ: number, maxSZ: number): number {
    let removed = 0;
    for (let sz = minSZ; sz <= maxSZ; sz += 1) {
      for (let sx = minSX; sx <= maxSX; sx += 1) {
        removed += this.removeSector(sx, sz);
        this.stats.sectorVisits += 1;
      }
    }
    return removed;
  }

  private _clampSX(sx: number): number {
    return Math.max(0, Math.min(LOD_SECTORS_PER_SIDE - 1, sx));
  }

  private _clampSZ(sz: number): number {
    return Math.max(0, Math.min(LOD_SECTORS_PER_SIDE - 1, sz));
  }

  private _refreshCellGrid(minSX: number, maxSX: number, minSZ: number, maxSZ: number): void {
    const sideX = maxSX - minSX + 1;
    const sideZ = maxSZ - minSZ + 1;
    const count = sideX * sideZ;
    if (count > L3_LOD_MAX_CELLS) {
      throw new Error(`L3LodIndex cell grid overflow: ${count} > ${L3_LOD_MAX_CELLS}`);
    }
    this.cellMinSX = minSX;
    this.cellMaxSX = maxSX;
    this.cellMinSZ = minSZ;
    this.cellMaxSZ = maxSZ;
    this.cellSideX = sideX;
    this.cellSideZ = sideZ;
    this.cellCount = count;
    for (let iz = 0; iz < sideZ; iz += 1) {
      const sz = minSZ + iz;
      const minZ = sz * LOD_SECTOR_METERS - WORLD_HALF;
      for (let ix = 0; ix < sideX; ix += 1) {
        const sx = minSX + ix;
        const minX = sx * LOD_SECTOR_METERS - WORLD_HALF;
        const base = (iz * sideX + ix) * 6;
        this.cellBoxData[base] = minX - LOD_CANDIDATE_HALF;
        this.cellBoxData[base + 1] = 0;
        this.cellBoxData[base + 2] = minZ - LOD_CANDIDATE_HALF;
        this.cellBoxData[base + 3] = minX + LOD_SECTOR_METERS + LOD_CANDIDATE_HALF;
        this.cellBoxData[base + 4] = LOD_CELL_MAX_Y;
        this.cellBoxData[base + 5] = minZ + LOD_SECTOR_METERS + LOD_CANDIDATE_HALF;
      }
    }
  }

  syncReach(focusX: number, focusZ: number): LodSyncResult {
    const result = this.lastSync;
    let addedSectors = 0;
    let removedSectors = 0;
    let addedCandidates = 0;
    let removedCandidates = 0;
    const fx = Number.isFinite(focusX) ? focusX : 0;
    const fz = Number.isFinite(focusZ) ? focusZ : 0;
    let minSX = this._clampSX(Math.floor((fx - L3_LOD_MAX_REACH + WORLD_HALF) / LOD_SECTOR_METERS));
    let maxSX = this._clampSX(Math.floor((fx + L3_LOD_MAX_REACH + WORLD_HALF) / LOD_SECTOR_METERS));
    let minSZ = this._clampSZ(Math.floor((fz - L3_LOD_MAX_REACH + WORLD_HALF) / LOD_SECTOR_METERS));
    let maxSZ = this._clampSZ(Math.floor((fz + L3_LOD_MAX_REACH + WORLD_HALF) / LOD_SECTOR_METERS));
    if (maxSX < minSX || maxSZ < minSZ) {
      result.addedSectors = 0;
      result.removedSectors = 0;
      result.addedCandidates = 0;
      result.removedCandidates = 0;
      result.visitedSectors = 0;
      return result;
    }
    const rawSideX = maxSX - minSX + 1;
    const rawSideZ = maxSZ - minSZ + 1;
    if (rawSideX * rawSideZ > L3_LOD_MAX_CELLS) {
      const scale = Math.sqrt(L3_LOD_MAX_CELLS / (rawSideX * rawSideZ));
      let sideX = Math.max(1, Math.min(rawSideX, Math.floor(rawSideX * scale)));
      let sideZ = Math.max(1, Math.min(rawSideZ, Math.floor(rawSideZ * scale)));
      if (sideX * sideZ > L3_LOD_MAX_CELLS) {
        sideX = Math.max(1, Math.min(sideX, Math.floor(L3_LOD_MAX_CELLS / sideZ)));
      }
      const focusSX = this._clampSX(lodSectorXOf(fx));
      const focusSZ = this._clampSZ(lodSectorZOf(fz));
      minSX = Math.max(minSX, Math.min(maxSX - sideX + 1, focusSX - (sideX >> 1)));
      minSZ = Math.max(minSZ, Math.min(maxSZ - sideZ + 1, focusSZ - (sideZ >> 1)));
      maxSX = minSX + sideX - 1;
      maxSZ = minSZ + sideZ - 1;
    }

    if (!this.hasReach) {
      this.hasReach = true;
      addedCandidates = this._addSectorRect(minSX, maxSX, minSZ, maxSZ);
      addedSectors = (maxSX - minSX + 1) * (maxSZ - minSZ + 1);
      this._refreshCellGrid(minSX, maxSX, minSZ, maxSZ);
    } else {
      const oldMinSX = this.cellMinSX;
      const oldMaxSX = this.cellMaxSX;
      const oldMinSZ = this.cellMinSZ;
      const oldMaxSZ = this.cellMaxSZ;
      const same = oldMinSX === minSX && oldMaxSX === maxSX && oldMinSZ === minSZ && oldMaxSZ === maxSZ;
      if (!same) {
        const ovMinSX = Math.max(oldMinSX, minSX);
        const ovMaxSX = Math.min(oldMaxSX, maxSX);
        const ovMinSZ = Math.max(oldMinSZ, minSZ);
        const ovMaxSZ = Math.min(oldMaxSZ, maxSZ);
        if (ovMinSX > ovMaxSX || ovMinSZ > ovMaxSZ) {
          removedCandidates = this._removeSectorRect(oldMinSX, oldMaxSX, oldMinSZ, oldMaxSZ);
          removedSectors = (oldMaxSX - oldMinSX + 1) * (oldMaxSZ - oldMinSZ + 1);
          addedCandidates = this._addSectorRect(minSX, maxSX, minSZ, maxSZ);
          addedSectors = (maxSX - minSX + 1) * (maxSZ - minSZ + 1);
        } else {
          if (minSX < oldMinSX) {
            const w = oldMinSX - minSX;
            const h = maxSZ - minSZ + 1;
            addedCandidates += this._addSectorRect(minSX, oldMinSX - 1, minSZ, maxSZ);
            addedSectors += w * h;
          }
          if (maxSX > oldMaxSX) {
            const w = maxSX - oldMaxSX;
            const h = maxSZ - minSZ + 1;
            addedCandidates += this._addSectorRect(oldMaxSX + 1, maxSX, minSZ, maxSZ);
            addedSectors += w * h;
          }
          const icMinSX = ovMinSX;
          const icMaxSX = ovMaxSX;
          if (minSZ < oldMinSZ) {
            const w = icMaxSX - icMinSX + 1;
            const h = oldMinSZ - minSZ;
            addedCandidates += this._addSectorRect(icMinSX, icMaxSX, minSZ, oldMinSZ - 1);
            addedSectors += w * h;
          }
          if (maxSZ > oldMaxSZ) {
            const w = icMaxSX - icMinSX + 1;
            const h = maxSZ - oldMaxSZ;
            addedCandidates += this._addSectorRect(icMinSX, icMaxSX, oldMaxSZ + 1, maxSZ);
            addedSectors += w * h;
          }
          if (minSX > oldMinSX) {
            const w = minSX - oldMinSX;
            const h = oldMaxSZ - oldMinSZ + 1;
            removedCandidates += this._removeSectorRect(oldMinSX, minSX - 1, oldMinSZ, oldMaxSZ);
            removedSectors += w * h;
          }
          if (maxSX < oldMaxSX) {
            const w = oldMaxSX - maxSX;
            const h = oldMaxSZ - oldMinSZ + 1;
            removedCandidates += this._removeSectorRect(maxSX + 1, oldMaxSX, oldMinSZ, oldMaxSZ);
            removedSectors += w * h;
          }
          const rcMinSX = ovMinSX;
          const rcMaxSX = ovMaxSX;
          if (minSZ > oldMinSZ) {
            const w = rcMaxSX - rcMinSX + 1;
            const h = minSZ - oldMinSZ;
            removedCandidates += this._removeSectorRect(rcMinSX, rcMaxSX, oldMinSZ, minSZ - 1);
            removedSectors += w * h;
          }
          if (maxSZ < oldMaxSZ) {
            const w = rcMaxSX - rcMinSX + 1;
            const h = oldMaxSZ - maxSZ;
            removedCandidates += this._removeSectorRect(rcMinSX, rcMaxSX, maxSZ + 1, oldMaxSZ);
            removedSectors += w * h;
          }
        }
        this._refreshCellGrid(minSX, maxSX, minSZ, maxSZ);
      }
    }
    this.stats.addedSectors += addedSectors;
    this.stats.removedSectors += removedSectors;
    result.addedSectors = addedSectors;
    result.removedSectors = removedSectors;
    result.addedCandidates = addedCandidates;
    result.removedCandidates = removedCandidates;
    result.visitedSectors = addedSectors + removedSectors;
    return result;
  }

  plan(
    focusX: number,
    focusZ: number,
    planeData: Float32Array | null,
    out: LodSelectionOut,
    teleport = false,
    camera: { x: number; y: number; z: number } | null = null,
    // 与另一处默认值必须同时保持 Infinity（两入口各有门禁：r8 探针 / lod-engine 新用例）
    perfTriBudget = Infinity,
  ): LodSelectionOut {
    return planLodSelection(this, focusX, focusZ, planeData, out, teleport, camera, perfTriBudget);
  }

  denseIndexOfExt(extId: number): number {
    const v = this.extToDense.get(extId);
    return v === undefined ? -1 : v;
  }

  tierOfExt(extId: number): number {
    const dense = this.extToDense.get(extId);
    return dense === undefined ? L3_LOD_OFF : this.tier[dense];
  }

  isSelectedExt(extId: number): boolean {
    const dense = this.extToDense.get(extId);
    return dense !== undefined && (this.selectedMask[dense] & 1) !== 0;
  }

  isVisibleExt(extId: number): boolean {
    const dense = this.extToDense.get(extId);
    return dense !== undefined && (this.visibleMask[dense] & 1) !== 0;
  }

  keyOfExt(extId: number): string | null {
    const dense = this.extToDense.get(extId);
    return dense === undefined ? null : this.keys[dense];
  }

  clear(): void {
    for (let i = 0; i < this.count; i += 1) this.keys[i] = "";
    this.count = 0;
    this.extToDense.clear();
    this.cellIds.clear();
    this.pendingRemovedCount = 0;
    this.cellCount = 0;
    this.cellSideX = 0;
    this.cellSideZ = 0;
    this.cellMinSX = 0;
    this.cellMaxSX = -1;
    this.cellMinSZ = 0;
    this.cellMaxSZ = -1;
    this.hasReach = false;
    this.orderFilled = 0;
    this.order.fill(-1);
    this.stats.sectorVisits = 0;
    this.stats.sectorCacheBuilds = 0;
    this.stats.addedSectors = 0;
    this.stats.removedSectors = 0;
    this.stats.addedCandidates = 0;
    this.stats.removedCandidates = 0;
    this.stats.keysCreated = 0;
    this.stats.allocations = 0;
    this.stats.planVisits = 0;
    this.stats.sortComparisons = 0;
    this.lastSync.addedSectors = 0;
    this.lastSync.removedSectors = 0;
    this.lastSync.addedCandidates = 0;
    this.lastSync.removedCandidates = 0;
    this.lastSync.visitedSectors = 0;
  }
}

export function planLodSelection(
  index: L3LodIndex,
  focusX: number,
  focusZ: number,
  _planeData: Float32Array | null,
  out: LodSelectionOut,
  teleport = false,
  camera: { x: number; y: number; z: number } | null = null,
  // 与另一处默认值必须同时保持 Infinity（两入口各有门禁：r8 探针 / lod-engine 新用例）
  perfTriBudget = Infinity,
): LodSelectionOut {
  const n = index.count;
  const order = index.order;
  const scratch = index.orderScratch;
  const counts = index.radixCounts;
  const dist = index.dist;
  const pos = index.pos;
  ensureSortScratch(index.capacity);
  const incumbent = _sortIncumbent;
  const assignedArr = _sortAssigned;
  for (let i = 0; i < n; i += 1) {
    const fl = Math.max(1, Number(index.floors[i] ?? 1));
    const side = areaSideOf(BLOCK_FOOTPRINT, (fl + 1) * FLOOR_H, BLOCK_FOOTPRINT);
    let desired: number;
    if (camera) {
      // R7 v2：camera.position → building AABB nearest point；screenArea=areaSide²/distSq；阈值=(BASE_AREA_SIDE/radius)²（与 lodSwitch 同源）
      const cx = pos[2 * i];
      const cz = pos[2 * i + 1];
      const half = BLOCK_FOOTPRINT / 2;
      const bh = (fl + 1) * FLOOR_H;
      const nx = Math.max(cx - half, Math.min(cx + half, camera.x));
      const ny = Math.max(0, Math.min(bh, camera.y));
      const nz = Math.max(cz - half, Math.min(cz + half, camera.z));
      const ddx = camera.x - nx;
      const ddy = camera.y - ny;
      const ddz = camera.z - nz;
      const distSq = ddx * ddx + ddy * ddy + ddz * ddz;
      dist[i] = Math.sqrt(distSq);
      const screenArea = (side * side) / Math.max(1e-9, distSq);
      const prev = index.prevTier[i];
      desired = L3_LOD_OFF;
      for (let bi = 0; bi < L3_LOD_BANDS.length; bi += 1) {
        const band = L3_LOD_BANDS[bi];
        const r =
          prev === L3_LOD_NONE
            ? band.radiusM
            : prev <= bi
              ? band.radiusM + band.hystM
              : band.radiusM - band.hystM;
        const threshold = (BASE_AREA_SIDE / Math.max(1e-6, r)) ** 2;
        if (screenArea >= threshold - 1e-12) {
          desired = bi;
          break;
        }
      }
    } else {
      const dx = pos[2 * i] - focusX;
      const dz = pos[2 * i + 1] - focusZ;
      dist[i] = Math.sqrt(dx * dx + dz * dz);
      desired = tierForDistance(dist[i], index.prevTier[i], L3_LOD_BANDS, side);
    }
    const oldTier = index.tier[i];
    incumbent[i] = !teleport && oldTier !== L3_LOD_OFF && oldTier === desired ? 0 : 1;
    assignedArr[i] = desired;
    order[i] = i;
  }
  _sortDist = dist;
  const prevFilled = index.orderFilled;
  if (prevFilled > n) {
    for (let i = n; i < prevFilled; i += 1) order[i] = -1;
  }
  index.orderFilled = n;
  // 稳定 LSD 基数排序：先 dist 4×8bit（并列次级键），再有效距离 4×8bit（incumbent -256m），只排 [0,n)；相等键保持索引升序。
  let src = order;
  let dst = scratch;
  for (let pass = 0; pass < 8; pass += 1) {
    const shift = (pass & 3) * 8;
    const keyOf = pass >= 4;
    counts.fill(0);
    for (let i = 0; i < n; i += 1) {
      const idx = src[i];
      const key = keyOf
        ? floatSortKey(_sortDist[idx] - (_sortIncumbent[idx] === 0 ? LOD_INCUMBENT_MARGIN_M : 0))
        : floatSortKey(_sortDist[idx]);
      counts[(key >>> shift) & 255] += 1;
    }
    let sum = 0;
    for (let b = 0; b < 256; b += 1) {
      const c = counts[b];
      counts[b] = sum;
      sum += c;
    }
    for (let i = 0; i < n; i += 1) {
      const idx = src[i];
      const key = keyOf
        ? floatSortKey(_sortDist[idx] - (_sortIncumbent[idx] === 0 ? LOD_INCUMBENT_MARGIN_M : 0))
        : floatSortKey(_sortDist[idx]);
      dst[counts[(key >>> shift) & 255]++] = idx;
    }
    const tmp = src;
    src = dst;
    dst = tmp;
  }
  _sortComparisons = 0;
  index.stats.sortComparisons += _sortComparisons;
  index.stats.planVisits += n;

  let addedCount = 0;
  let removedCount = 0;
  let changedTierCount = 0;
  const pending = index.pendingRemoved;
  for (let i = 0; i < index.pendingRemovedCount; i += 1) {
    if (removedCount < out.removed.length) out.removed[removedCount] = pending[i];
    removedCount += 1;
  }
  index.pendingRemovedCount = 0;

  let totalWeight = 0;
  for (let i = 0; i < n; i += 1) {
    const t = assignedArr[i];
    if (t !== L3_LOD_OFF) totalWeight += tierTriWeightOf(t, index.floors[i]);
  }
  // perf-only：性能测试显式传 perfTriBudget 时才启用超预算轮次式降档（每轮按有效距离从远到近，
  // 每栋每轮只降一档；直到 totalWeight <= 预算或无楼可降；末档仍超时同轮置 OFF）。
  // 运行时默认 perfTriBudget=Infinity → 不检查预算，档位完全由 screenArea 阈值决定。
  index.lastDowngradeRounds = 0;
  if (Number.isFinite(perfTriBudget) && totalWeight > perfTriBudget) {
    let anyDowngraded = true;
    while (totalWeight > perfTriBudget && anyDowngraded) {
      anyDowngraded = false;
      index.lastDowngradeRounds += 1;
      for (let k = n - 1; k >= 0 && totalWeight > perfTriBudget; k -= 1) {
        const dense = order[k];
        const assigned = assignedArr[dense];
        if (assigned === L3_LOD_OFF) continue;
        const floors = index.floors[dense];
        const oldW = tierTriWeightOf(assigned, floors);
        const next = assigned === L3_LOD_BANDS.length - 1 ? L3_LOD_OFF : assigned + 1;
        const newW = next === L3_LOD_OFF ? 0 : tierTriWeightOf(next, floors);
        if (newW >= oldW) continue;
        totalWeight -= oldW - newW;
        assignedArr[dense] = next;
        anyDowngraded = true;
      }
    }
  }

  const selectedByTier = out.selectedByTier;
  const triUsedByTier = out.triUsedByTier;
  for (let t = 0; t < L3_LOD_BANDS.length; t += 1) {
    selectedByTier[t] = 0;
    triUsedByTier[t] = 0;
  }

  for (let k = 0; k < n; k += 1) {
    const dense = order[k];
    const oldTier = index.tier[dense];
    const assigned = assignedArr[dense];
    index.tier[dense] = assigned;
    index.prevTier[dense] = assigned;
    index.selectedMask[dense] = assigned !== L3_LOD_OFF ? 1 : 0;
    if (assigned !== L3_LOD_OFF) {
      selectedByTier[assigned] += 1;
      triUsedByTier[assigned] += tierTriWeightOf(assigned, index.floors[dense]);
    }
    const extId = index.intToExt[dense];
    if (oldTier !== assigned) {
      if (oldTier === L3_LOD_OFF) {
        if (addedCount < out.added.length) out.added[addedCount] = extId;
        addedCount += 1;
      } else if (assigned === L3_LOD_OFF) {
        if (removedCount < out.removed.length) out.removed[removedCount] = extId;
        removedCount += 1;
      } else {
        if (changedTierCount < out.changedTier.length) out.changedTier[changedTierCount] = extId;
        changedTierCount += 1;
      }
    }
  }

  let selectedCount = 0;
  for (let t = 0; t < L3_LOD_BANDS.length; t += 1) selectedCount += selectedByTier[t];
  const changed = addedCount > 0 || removedCount > 0 || changedTierCount > 0;
  if (changed) out.selectionVersion += 1;
  out.changed = changed;
  out.addedCount = addedCount;
  out.removedCount = removedCount;
  out.changedTierCount = changedTierCount;
  out.selectedCount = selectedCount;
  out.focusX = focusX;
  out.focusZ = focusZ;
  return out;
}
