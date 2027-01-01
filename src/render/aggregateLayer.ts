// tier3（aggregate-box）：1 个 InstancedMesh 16×H×16 盒 12 tris/栋，单 scene；dirty 数值签名不变不写/不上传。
import * as THREE from "three";
import { FLOOR_H } from "../gen/layout";
import type { DestroyLedger } from "../core/destroyLedger";
import { resolveEntityState } from "../core/destroyLedger";
import { L3_LOD_BANDS, type L3LodIndex } from "../core/lodPlan";
import type { LodResult } from "./lodEngine";

export const AGGREGATE_TIER = L3_LOD_BANDS.length - 1;
export const AGGREGATE_CAPACITY = 2048;
export const AGGREGATE_TRIS_PER_INSTANCE = 12;
export const AGGREGATE_BOX_SIZE = 16;
export const AGGREGATE_COLLAPSE_Y = 0.18;

// branch-justification: ①district 索引 0/1/2 由 lodPlan.lodDistrictIndexOf 冻结；固定表替代分支；②Math.min/max 夹取
const AGGREGATE_COLORS = [0x8a8478, 0x99858c, 0x7c8794];

export interface AggregateStats {
  selected: number;
  visible: number;
  rendered: number;
  collapsed: number;
  skippedCollapsed: number;
  uploads: number;
  triangles: number;
  meshes: number;
  capacity: number;
}

export class AggregateLayer {
  readonly group: THREE.Group;
  private readonly scene: THREE.Scene;
  private readonly mesh: THREE.InstancedMesh;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.Material;
  private readonly collapsedCache = new Map<number, boolean>();
  private readonly collapsedRev = new Map<number, number>();
  private lastLedgerRevision = -1;
  private lastSig = -1;
  private lastCollapsedHash = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private renderedCount = 0;
  private collapsedCount = 0;
  private skippedCollapsedCount = 0;
  private selectedCount = 0;
  private visibleCount = 0;
  uploads = 0;

  constructor(scene: THREE.Scene, capacity = AGGREGATE_CAPACITY) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = "aggregate-layer";
    this.group.visible = false;
    this.geo = new THREE.BoxGeometry(1, 1, 1);
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, capacity);
    this.mesh.name = "aggregate-box";
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.visible = true;
    this.group.add(this.mesh);
    scene.add(this.group);
  }

  applyLod(
    result: LodResult,
    index: L3LodIndex,
    ledgerRevision: number,
    ledger: DestroyLedger | null,
    seed: number,
  ): void {
    this.selectedCount = result.selectedByTier[AGGREGATE_TIER] ?? 0;
    this.visibleCount = result.visibleByTier[AGGREGATE_TIER] ?? 0;
    const visibleIds = result.visibleIndices;
    const extToDense = index.extToDense;
    const tierArr = index.tier;
    const keyArr = index.keys;
    if (ledgerRevision !== this.lastLedgerRevision) {
      this.lastLedgerRevision = ledgerRevision;
      let h = 2166136261;
      if (ledger === null) {
        this.collapsedCache.clear();
        this.collapsedRev.clear();
      } else {
        for (let i = 0; i < result.visibleCount; i += 1) {
          const extId = visibleIds[i];
          const dense = extToDense.get(extId);
          if (dense === undefined || tierArr[dense] !== AGGREGATE_TIER) continue;
          const state = resolveEntityState(ledger, seed, keyArr[dense]);
          const collapsed = state?.collapsed === true;
          this.collapsedCache.set(extId, collapsed);
          this.collapsedRev.set(extId, ledgerRevision);
          h = Math.imul(h ^ (extId + 1), 16777619);
          if (collapsed) h = Math.imul(h ^ 1, 16777619);
        }
      }
      this.lastCollapsedHash = h;
    }
    let sig = 2166136261;
    const tierVersion =
      result.visibleTierVersion !== undefined
        ? (result.visibleTierVersion[AGGREGATE_TIER] ?? 0)
        : result.visibilityVersion;
    sig = Math.imul(sig ^ tierVersion, 16777619);
    sig = Math.imul(sig ^ this.lastCollapsedHash, 16777619);
    sig = Math.imul(sig ^ AGGREGATE_TIER, 16777619);
    sig = Math.imul(sig ^ result.visibleByTier[AGGREGATE_TIER], 16777619);
    if (sig === this.lastSig && this.group.visible) return;
    this.group.visible = true;
    const posArr = index.pos;
    const floorsArr = index.floors;
    const districtArr = index.district;
    const capacity = this.mesh.instanceMatrix.count;
    let count = 0;
    let collapsedCount = 0;
    let skippedCollapsed = 0;
    for (let i = 0; i < result.visibleCount; i += 1) {
      const extId = visibleIds[i];
      const dense = extToDense.get(extId);
      if (dense === undefined) continue;
      if (tierArr[dense] !== AGGREGATE_TIER) continue;
      let collapsed = false;
      if (ledger !== null) {
        const cached = this.collapsedCache.get(extId);
        if (cached === undefined || this.collapsedRev.get(extId) !== ledgerRevision) {
          const state = resolveEntityState(ledger, seed, keyArr[dense]);
          collapsed = state?.collapsed === true;
          this.collapsedCache.set(extId, collapsed);
          this.collapsedRev.set(extId, ledgerRevision);
        } else {
          collapsed = cached;
        }
      }
      if (collapsed) {
        skippedCollapsed += 1;
        continue;
      }
      if (count >= capacity) break;
      const x = posArr[2 * dense];
      const z = posArr[2 * dense + 1];
      const h = (floorsArr[dense] + 1) * FLOOR_H;
      const dIdx = Math.max(0, Math.min(AGGREGATE_COLORS.length - 1, districtArr[dense]));
      this.color.setHex(AGGREGATE_COLORS[dIdx]);
      this.pos.set(x, h / 2, z);
      this.scale.set(AGGREGATE_BOX_SIZE, h, AGGREGATE_BOX_SIZE);
      this.matrix.compose(this.pos, IDENTITY_QUAT, this.scale);
      this.mesh.setMatrixAt(count, this.matrix);
      this.mesh.setColorAt(count, this.color);
      count += 1;
    }
    this.mesh.count = count;
    const matrix = this.mesh.instanceMatrix as unknown as {
      clearUpdateRanges?: () => void;
      addUpdateRange?: (start: number, count: number) => void;
      needsUpdate: boolean;
    };
    matrix.clearUpdateRanges?.();
    if (count > 0) matrix.addUpdateRange?.(0, count * 16);
    matrix.needsUpdate = true;
    const color = this.mesh.instanceColor as unknown as {
      clearUpdateRanges?: () => void;
      addUpdateRange?: (start: number, count: number) => void;
      needsUpdate: boolean;
    } | null;
    if (color) {
      color.clearUpdateRanges?.();
      if (count > 0) color.addUpdateRange?.(0, count * 3);
      color.needsUpdate = true;
    }
    this.renderedCount = count;
    this.collapsedCount = collapsedCount;
    this.skippedCollapsedCount = skippedCollapsed;
    this.lastSig = sig;
    this.uploads += 1;
  }

  clear(): void {
    this.group.visible = false;
    this.mesh.count = 0;
    this.renderedCount = 0;
    this.collapsedCount = 0;
    this.skippedCollapsedCount = 0;
    this.selectedCount = 0;
    this.visibleCount = 0;
    this.lastSig = -1;
    this.lastLedgerRevision = -1;
    this.lastCollapsedHash = 0;
    this.collapsedCache.clear();
    this.collapsedRev.clear();
  }

  stats(): AggregateStats {
    return {
      selected: this.selectedCount,
      visible: this.visibleCount,
      rendered: this.renderedCount,
      collapsed: this.collapsedCount,
      skippedCollapsed: this.skippedCollapsedCount,
      uploads: this.uploads,
      triangles: this.renderedCount * AGGREGATE_TRIS_PER_INSTANCE,
      meshes: 1,
      capacity: this.mesh.instanceMatrix.count,
    };
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.mesh.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}

const IDENTITY_QUAT = new THREE.Quaternion();
