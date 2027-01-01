// 主线程 LOD 编排：焦点移动/账本版本门控选档 + 先选档后视锥 + 可见集/掩码 + 结构量计数。无 Worker / 无 DOM / 无 three。
import {
  L3LodIndex,
  L3_LOD_BANDS,
  L3_LOD_MAX_CAPACITY,
  L3_LOD_MAX_SELECTED,
  L3_LOD_MAX_CELLS,
  LOD_MOVE_EPS,
  LOD_TELEPORT_EPS,
  createLodSelectionOut,
  planLodSelection,
  lodSectorKeyOf,
  type LodSelectionOut,
  type LodSectorSource,
} from "../core/lodPlan";
import {
  FRUSTUM_PLANE_DATA_LENGTH,
  computeVisibleIndices,
  frustumPlaneDataEqual,
} from "../core/frustumCull";

export interface LodDiag {
  allocations: number;
  sectorVisits: number;
  sectorCacheBuilds: number;
  addedSectors: number;
  removedSectors: number;
  addedCandidates: number;
  removedCandidates: number;
  keysCreated: number;
  recompute: number;
  selectionRecomputes: number;
  selectionSkips: number;
  cellTests: number;
  boxTests: number;
  tested: number;
  culled: number;
  visible: number;
  frustumCellTests: number;
  frustumBoxTests: number;
  frustumRecomputes: number;
  frustumCacheHits: number;
  planVisits: number;
  sortComparisons: number;
}

export interface LodResult {
  selectionVersion: number;
  visibilityVersion: number;
  visibleIndices: Uint32Array;
  visibleCount: number;
  visibleAdded: Uint32Array;
  visibleAddedCount: number;
  visibleRemoved: Uint32Array;
  visibleRemovedCount: number;
  visibleTierVersion: Int32Array;
  visibleMask: Uint8Array;
  tierMask: Uint8Array;
  selectedCount: number;
  selectedByTier: Int32Array;
  visibleByTier: Int32Array;
  triUsedByTier: Int32Array;
  ledgerRevision: number;
  stats: LodDiag;
}

function createDiag(): LodDiag {
  return {
    allocations: 0,
    sectorVisits: 0,
    sectorCacheBuilds: 0,
    addedSectors: 0,
    removedSectors: 0,
    addedCandidates: 0,
    removedCandidates: 0,
    keysCreated: 0,
    recompute: 0,
    selectionRecomputes: 0,
    selectionSkips: 0,
    cellTests: 0,
    boxTests: 0,
    tested: 0,
    culled: 0,
    visible: 0,
    frustumCellTests: 0,
    frustumBoxTests: 0,
    frustumRecomputes: 0,
    frustumCacheHits: 0,
    planVisits: 0,
    sortComparisons: 0,
  };
}

export class LodEngine {
  readonly index: L3LodIndex;
  readonly selection: LodSelectionOut;
  readonly diag: LodDiag;
  readonly result: LodResult;
  private readonly _visibleCells = new Uint32Array(L3_LOD_MAX_CELLS);
  private readonly _cellCandidates = new Uint32Array(L3_LOD_MAX_SELECTED);
  private readonly _cellDense = new Int32Array(L3_LOD_MAX_SELECTED);
  private readonly _subBoxData = new Float32Array(6 * L3_LOD_MAX_SELECTED);
  private readonly _outLocal = new Uint32Array(L3_LOD_MAX_SELECTED);
  private readonly _newVisibleIds = new Uint32Array(L3_LOD_MAX_SELECTED);
  private readonly _visibleSeen = new Uint8Array(L3_LOD_MAX_CAPACITY);
  private readonly _visibleTierCache = new Uint8Array(L3_LOD_MAX_CAPACITY);
  private readonly _planeCache = new Float32Array(FRUSTUM_PLANE_DATA_LENGTH);
  private _hasFocus = false;
  private _lastFocusX = 0;
  private _lastFocusZ = 0;
  private _hasCam = false;
  private _lastCamDist = 0;
  private _lastCamY = 0;
  private _selectionDirty = false;
  private _hasFrustumCache = false;
  private _frustumSelectionVersion = -1;
  private _ledgerRevision = 0;

  constructor(source?: LodSectorSource) {
    this.index = new L3LodIndex(source);
    this.selection = createLodSelectionOut();
    this.diag = createDiag();
    this.result = {
      selectionVersion: 0,
      visibilityVersion: 0,
      visibleIndices: new Uint32Array(L3_LOD_MAX_SELECTED),
      visibleCount: 0,
      visibleAdded: new Uint32Array(L3_LOD_MAX_SELECTED),
      visibleAddedCount: 0,
      visibleRemoved: new Uint32Array(L3_LOD_MAX_SELECTED),
      visibleRemovedCount: 0,
      visibleTierVersion: new Int32Array(L3_LOD_BANDS.length),
      visibleMask: this.index.visibleMask,
      tierMask: this.index.tier,
      selectedCount: 0,
      selectedByTier: this.selection.selectedByTier,
      visibleByTier: new Int32Array(L3_LOD_BANDS.length),
      triUsedByTier: this.selection.triUsedByTier,
      ledgerRevision: 0,
      stats: this.diag,
    };
    this._syncDiag();
  }

  private _syncDiag(): void {
    const s = this.index.stats;
    this.diag.allocations = s.allocations;
    this.diag.sectorVisits = s.sectorVisits;
    this.diag.sectorCacheBuilds = s.sectorCacheBuilds;
    this.diag.addedSectors = s.addedSectors;
    this.diag.removedSectors = s.removedSectors;
    this.diag.addedCandidates = s.addedCandidates;
    this.diag.removedCandidates = s.removedCandidates;
    this.diag.keysCreated = s.keysCreated;
    this.diag.planVisits = s.planVisits;
    this.diag.sortComparisons = s.sortComparisons;
  }

  private _syncResultRefs(): void {
    this.result.visibleMask = this.index.visibleMask;
    this.result.tierMask = this.index.tier;
    this.result.selectedByTier = this.selection.selectedByTier;
    this.result.triUsedByTier = this.selection.triUsedByTier;
    this.result.selectedCount = this.selection.selectedCount;
    this.result.selectionVersion = this.selection.selectionVersion;
  }

  markSelectionDirty(): void {
    this._selectionDirty = true;
  }

  setLedgerRevision(ledgerRevision: number): void {
    this._ledgerRevision = ledgerRevision;
    this.result.ledgerRevision = ledgerRevision;
  }

  update(
    focusX: number,
    focusZ: number,
    planeData: Float32Array | null,
    ledgerRevision?: number,
    camera: { x: number; y: number; z: number } | null = null,
  ): boolean {
    if (ledgerRevision !== undefined) {
      this._ledgerRevision = ledgerRevision;
      this.result.ledgerRevision = ledgerRevision;
    }
    return this.updateIfMoved(focusX, focusZ, planeData, camera);
  }

  updateIfMoved(
    focusX: number,
    focusZ: number,
    planeData: Float32Array | null,
    camera: { x: number; y: number; z: number } | null = null,
  ): boolean {
    let moved = !this._hasFocus;
    let teleport = false;
    if (!moved) {
      const dx = focusX - this._lastFocusX;
      const dz = focusZ - this._lastFocusZ;
      const d2 = dx * dx + dz * dz;
      moved = d2 > LOD_MOVE_EPS * LOD_MOVE_EPS;
      teleport = moved && d2 > LOD_TELEPORT_EPS * LOD_TELEPORT_EPS;
    }
    if (camera) {
      const hd = Math.hypot(camera.x - focusX, camera.z - focusZ);
      const dy = Math.abs(camera.y - this._lastCamY);
      if (!this._hasCam) moved = true;
      else if (Math.abs(hd - this._lastCamDist) > LOD_MOVE_EPS || dy > LOD_MOVE_EPS) {
        moved = true;
        if (Math.abs(hd - this._lastCamDist) > LOD_TELEPORT_EPS || dy > LOD_TELEPORT_EPS) teleport = true;
      }
    }
    if (!moved && !this._selectionDirty) {
      this.diag.selectionSkips += 1;
      return false;
    }
    this.index.syncReach(focusX, focusZ);
    // 运行时只按屏幕占比选档：不传第 7 参 perfTriBudget（默认 Infinity = 不检查 960k 预算；仅性能测试显式传）
    planLodSelection(this.index, focusX, focusZ, planeData, this.selection, teleport, camera);
    if (camera) {
      this._hasCam = true;
      this._lastCamDist = Math.hypot(camera.x - focusX, camera.z - focusZ);
      this._lastCamY = camera.y;
    }
    this._lastFocusX = focusX;
    this._lastFocusZ = focusZ;
    this._hasFocus = true;
    this._selectionDirty = false;
    this.diag.recompute += 1;
    this.diag.selectionRecomputes += 1;
    this._syncDiag();
    this._syncResultRefs();
    this.result.visibleMask = this.index.visibleMask;
    this.result.tierMask = this.index.tier;
    return true;
  }

  applyFrustum(planeData: Float32Array): LodResult {
    if (planeData.length < FRUSTUM_PLANE_DATA_LENGTH) {
      throw new Error(`planeData too small: ${planeData.length}, need ${FRUSTUM_PLANE_DATA_LENGTH}`);
    }
    const planesSame =
      this._hasFrustumCache && frustumPlaneDataEqual(planeData, this._planeCache);
    const selectionSame = this._frustumSelectionVersion === this.selection.selectionVersion;
    this._syncResultRefs();
    if (planesSame && selectionSame) {
      this.diag.frustumCacheHits += 1;
      this.diag.cellTests = 0;
      this.diag.frustumCellTests = 0;
      this.diag.boxTests = 0;
      this.diag.frustumBoxTests = 0;
      this.diag.tested = this.selection.selectedCount;
      this.diag.visible = this.result.visibleCount;
      this.diag.culled = this.selection.selectedCount - this.result.visibleCount;
      this.result.visibleAddedCount = 0;
      this.result.visibleRemovedCount = 0;
      return this.result;
    }

    for (let i = 0; i < FRUSTUM_PLANE_DATA_LENGTH; i += 1) this._planeCache[i] = planeData[i];
    this._hasFrustumCache = true;
    this._frustumSelectionVersion = this.selection.selectionVersion;
    this.diag.frustumRecomputes += 1;

    const idx = this.index;
    const cellCount = idx.cellCount;
    const visibleCellCount =
      cellCount > 0
        ? computeVisibleIndices(planeData, idx.cellBoxData, cellCount, null, this._visibleCells)
        : 0;

    const sideX = idx.cellSideX;
    const minSX = idx.cellMinSX;
    const minSZ = idx.cellMinSZ;
    const cellIds = idx.cellIds;
    const extToDense = idx.extToDense;
    const selectedMask = idx.selectedMask;
    const boxData = idx.boxData;
    let gathered = 0;
    for (let c = 0; c < visibleCellCount; c += 1) {
      const local = this._visibleCells[c];
      const ix = local % sideX;
      const iz = (local - ix) / sideX;
      const list = cellIds.get(lodSectorKeyOf(minSX + ix, minSZ + iz));
      if (!list) continue;
      for (let j = 0; j < list.length; j += 1) {
        const extId = list[j];
        const dense = extToDense.get(extId);
        if (dense === undefined) continue;
        if ((selectedMask[dense] & 1) === 0) continue;
        if (gathered >= this._cellCandidates.length) break;
        this._cellCandidates[gathered] = extId;
        this._cellDense[gathered] = dense;
        const src = dense * 6;
        const dst = gathered * 6;
        this._subBoxData[dst] = boxData[src];
        this._subBoxData[dst + 1] = boxData[src + 1];
        this._subBoxData[dst + 2] = boxData[src + 2];
        this._subBoxData[dst + 3] = boxData[src + 3];
        this._subBoxData[dst + 4] = boxData[src + 4];
        this._subBoxData[dst + 5] = boxData[src + 5];
        gathered += 1;
      }
    }

    const visibleLocalCount =
      gathered > 0
        ? computeVisibleIndices(planeData, this._subBoxData, gathered, null, this._outLocal)
        : 0;

    let newCount = 0;
    for (let i = 0; i < visibleLocalCount; i += 1) {
      const local = this._outLocal[i];
      this._newVisibleIds[newCount] = this._cellCandidates[local];
      newCount += 1;
    }

    const oldCount = this.result.visibleCount;
    let changed = newCount !== oldCount;
    if (!changed) {
      for (let i = 0; i < newCount; i += 1) {
        if (this._newVisibleIds[i] !== this.result.visibleIndices[i]) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) {
      for (let i = 0; i < newCount; i += 1) {
        const dense = extToDense.get(this._newVisibleIds[i]);
        if (dense === undefined) continue;
        if (this._visibleTierCache[dense] !== idx.tier[dense]) {
          changed = true;
          break;
        }
      }
    }
    const addedArr = this.result.visibleAdded;
    const removedArr = this.result.visibleRemoved;
    let addedCount = 0;
    let removedCount = 0;
    let tierBits = 0;
    if (changed) {
      const seen = this._visibleSeen;
      for (let i = 0; i < oldCount; i += 1) {
        const dense = extToDense.get(this.result.visibleIndices[i]);
        if (dense !== undefined) seen[dense] = 1;
      }
      for (let i = 0; i < newCount; i += 1) {
        const extId = this._newVisibleIds[i];
        const dense = extToDense.get(extId);
        if (dense === undefined) continue;
        const newTier = idx.tier[dense];
        if (seen[dense] === 1) {
          seen[dense] = 2;
          const oldTier = this._visibleTierCache[dense];
          if (oldTier !== newTier) {
            if (removedCount < removedArr.length) removedArr[removedCount] = extId;
            removedCount += 1;
            if (oldTier < L3_LOD_BANDS.length) tierBits |= 1 << oldTier;
            if (addedCount < addedArr.length) addedArr[addedCount] = extId;
            addedCount += 1;
            if (newTier < L3_LOD_BANDS.length) tierBits |= 1 << newTier;
          }
        } else {
          if (addedCount < addedArr.length) addedArr[addedCount] = extId;
          addedCount += 1;
          if (newTier < L3_LOD_BANDS.length) tierBits |= 1 << newTier;
        }
        this._visibleTierCache[dense] = newTier;
      }
      for (let i = 0; i < oldCount; i += 1) {
        const extId = this.result.visibleIndices[i];
        const dense = extToDense.get(extId);
        if (dense === undefined) continue;
        if (seen[dense] !== 2) {
          if (removedCount < removedArr.length) removedArr[removedCount] = extId;
          removedCount += 1;
          const oldTier = this._visibleTierCache[dense];
          if (oldTier < L3_LOD_BANDS.length) tierBits |= 1 << oldTier;
          this._visibleTierCache[dense] = 0;
        }
        seen[dense] = 0;
      }
      for (let t = 0; t < L3_LOD_BANDS.length; t += 1) {
        if ((tierBits & (1 << t)) !== 0) this.result.visibleTierVersion[t] += 1;
      }
      const visibleMask = idx.visibleMask;
      for (let i = 0; i < oldCount; i += 1) {
        const extId = this.result.visibleIndices[i];
        const dense = extToDense.get(extId);
        if (dense !== undefined) visibleMask[dense] = 0;
      }
      for (let i = 0; i < newCount; i += 1) {
        const extId = this._newVisibleIds[i];
        this.result.visibleIndices[i] = extId;
        const dense = extToDense.get(extId);
        if (dense !== undefined) visibleMask[dense] = 1;
      }
      this.result.visibleCount = newCount;
      this.result.visibilityVersion += 1;
    } else {
      for (let i = 0; i < newCount; i += 1) {
        const dense = extToDense.get(this._newVisibleIds[i]);
        if (dense !== undefined) this._visibleTierCache[dense] = idx.tier[dense];
      }
    }
    this.result.visibleAddedCount = addedCount;
    this.result.visibleRemovedCount = removedCount;

    const visibleByTier = this.result.visibleByTier;
    visibleByTier.fill(0);
    for (let i = 0; i < this.result.visibleCount; i += 1) {
      const dense = extToDense.get(this.result.visibleIndices[i]);
      if (dense === undefined) continue;
      const t = idx.tier[dense];
      if (t < visibleByTier.length) visibleByTier[t] += 1;
    }
    const tested = this.selection.selectedCount;
    this.diag.cellTests = cellCount;
    this.diag.frustumCellTests = cellCount;
    this.diag.boxTests = gathered;
    this.diag.frustumBoxTests = gathered;
    this.diag.tested = tested;
    this.diag.visible = this.result.visibleCount;
    this.diag.culled = tested - this.result.visibleCount;
    this._syncResultRefs();
    return this.result;
  }

  getResult(): LodResult {
    this._syncResultRefs();
    return this.result;
  }

  getSelection(): LodSelectionOut {
    return this.selection;
  }

  getIndex(): L3LodIndex {
    return this.index;
  }

  reset(): void {
    this.index.clear();
    this.selection.selectionVersion = 0;
    this.selection.changed = false;
    this.selection.addedCount = 0;
    this.selection.removedCount = 0;
    this.selection.changedTierCount = 0;
    this.selection.selectedCount = 0;
    this.selection.selectedByTier.fill(0);
    this.selection.triUsedByTier.fill(0);
    this.selection.focusX = 0;
    this.selection.focusZ = 0;
    Object.assign(this.diag, createDiag());
    this.result.selectionVersion = 0;
    this.result.visibilityVersion = 0;
    this.result.visibleCount = 0;
    this.result.visibleAddedCount = 0;
    this.result.visibleRemovedCount = 0;
    this.result.selectedCount = 0;
    this.result.ledgerRevision = 0;
    this.result.selectedByTier.fill(0);
    this.result.visibleByTier.fill(0);
    this.result.visibleTierVersion.fill(0);
    this.result.triUsedByTier.fill(0);
    this._visibleSeen.fill(0);
    this._visibleTierCache.fill(0);
    this._hasFocus = false;
    this._lastFocusX = 0;
    this._lastFocusZ = 0;
    this._selectionDirty = false;
    this._hasFrustumCache = false;
    this._frustumSelectionVersion = -1;
    this._ledgerRevision = 0;
    this._planeCache.fill(Number.NaN);
    this._syncResultRefs();
    this._syncDiag();
  }
}

