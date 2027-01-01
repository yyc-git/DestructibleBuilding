/**
 * Batch -> InstancedMesh bridge (Phase 3b, self-managed packed/dead semantics).
 *
 * Reference: demos/v3-1-1-demo/src/render/k7Build.ts (packBatchMesh identity-hash +
 * update-range idea). This rewrite owns the per-batch mesh state directly instead of
 * reading vendor batch flags, and consumes the rewrite city state (`city.batches`,
 * `city.mats`, `part.dead`, `item.m/c`).
 *
 * Packed layout:
 *   slots [0 .. visible-1]   visible items (mesh.count = visible)
 *   slots [visible .. n-1]   dead items (zero matrix, never rendered)
 * Each item's `i` is rewritten to its packed slot so `DestroyCity.breakPart()`'s
 * `setMatrixAt(item.i, ZERO)` still targets the right slot. Dead items belonging to an
 * active rubble cluster stay visible (Rubble.draw writes their cluster transform).
 */
// branch-justification: ①类型名/阴影白名单（glass/pane/ped/car/wall、jp atlas 5 类）是
//   vendor `Z7`/renderOrder/k7Build 的冻结字面量；②packed 布局与 update-range 偏移是
//   three r159 实例缓冲协议常量，不可配置化。
import {
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  type Material,
  type Object3D,
} from "three";
import { NO_PROJECT_SET } from "../building/part";
import type { Batch, Block, Item, Part } from "../types";
import {
  ATLAS_TYPES,
  JP_ATLAS_FALLBACK_TYPES,
  resolveBatchGeometry,
  resolveBatchMaterial,
} from "./resolver";

export const RENDER_ORDER_BY_TYPE: Record<string, number> = { glass: 3, pane: 2 };
export const DYNAMIC_MATRIX_TYPES: ReadonlySet<string> = new Set(["ped", "car", "wall"]);

export interface BatchCityLike {
  batches: Record<string, Batch>;
  mats?: Record<string, Material | undefined>;
  blocks?: Block[];
}

export interface BatchRenderOptions {
  group: Object3D;
  mats?: Record<string, Material | undefined>;
  jpAtlasFallback?: Material;
}

export interface BatchSyncOptions {
  itemPart?: Map<Item, Part>;
  clusterParts?: ReadonlySet<Part>;
  force?: boolean;
}

export interface BatchRenderStats {
  meshes: number;
  instances: number;
  packed: number;
  hidden: number;
  full: number;
  skippedBatches: number;
  triangles: number;
}

interface MeshEntry {
  key: string;
  type: string;
  batch: Batch;
  mesh: InstancedMesh;
  geometry: ReturnType<typeof resolveBatchGeometry>["geometry"];
  owned: boolean;
  capacity: number;
  packSig: number;
  packedOrder: number[];
  packedCount: number;
  hiddenCount: number;
  atlasCount: number;
  skipped: boolean;
}

const ZERO_MATRIX = new Matrix4().makeScale(0, 0, 0);

const ITEM_IDS = new WeakMap<object, number>();
let NEXT_ITEM_ID = 1;

function itemIdOf(item: object): number {
  let id = ITEM_IDS.get(item);
  if (id === undefined) {
    id = NEXT_ITEM_ID;
    NEXT_ITEM_ID += 1;
    ITEM_IDS.set(item, id);
  }
  return id;
}

function configureMesh(
  mesh: InstancedMesh,
  type: string,
  batch: Batch,
  capacity: number,
): void {
  mesh.name = type;
  mesh.frustumCulled = false;
  if (batch.local) {
    mesh.computeBoundingSphere?.();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += 10;
  }
  mesh.castShadow = !NO_PROJECT_SET.has(type);
  mesh.receiveShadow = true;
  const renderOrder = RENDER_ORDER_BY_TYPE[type];
  if (renderOrder !== undefined) mesh.renderOrder = renderOrder;
  if (DYNAMIC_MATRIX_TYPES.has(type)) mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  (mesh as unknown as { __capacity?: number }).__capacity = capacity;
}

function itemPartsOf(city: BatchCityLike, itemPart?: Map<Item, Part>): Map<Item, Part> {
  if (itemPart) return itemPart;
  const map = new Map<Item, Part>();
  for (const block of city.blocks ?? []) {
    if (!block) continue;
    for (const part of block.parts ?? []) {
      if (!part) continue;
      for (const item of part.items ?? []) map.set(item, part);
    }
  }
  return map;
}

export class BatchRenderer {
  private readonly group: Object3D;
  private readonly mats: Record<string, Material | undefined>;
  private readonly fallback: Material;
  private readonly entries = new Map<string, MeshEntry>();
  private lastSkippedBatches = 0;

  constructor(opts: BatchRenderOptions) {
    this.group = opts.group;
    this.mats = opts.mats ?? {};
    this.fallback = opts.jpAtlasFallback ?? new MeshBasicMaterial({ color: 0xf0e6d2 });
  }

  /** Create/refresh meshes for every batch in `city`, packing dead items out of the draw range. */
  sync(city: BatchCityLike, opts: BatchSyncOptions = {}): BatchRenderStats {
    const itemParts = itemPartsOf(city, opts.itemPart);
    const clusterParts = opts.clusterParts;
    const materials = city.mats ?? this.mats;
    const liveKeys = new Set<string>();
    let skippedBatches = 0;
    let meshes = 0;
    let instances = 0;
    let packedTotal = 0;
    let hiddenTotal = 0;
    let fullTotal = 0;
    let triangles = 0;

    for (const [key, batch] of Object.entries(city.batches ?? {})) {
      if (!batch) continue;
      liveKeys.add(key);
      const type = batch.type;
      const items = batch.items ?? [];
      const needed = items.length;

      const material = resolveBatchMaterial(materials, type, this.fallback);
      if (!material) {
        skippedBatches += 1;
        continue;
      }

      let entry = this.entries.get(key);
      let fresh = false;
      if (entry && entry.batch !== batch) {
        this.disposeEntry(entry);
        this.entries.delete(key);
        entry = undefined;
      }
      if (!entry) {
        const resolved = resolveBatchGeometry(type, batch);
        const capacity = Math.max(16, Math.ceil(Math.max(needed, 1) * 1.2));
        const mesh = new InstancedMesh(resolved.geometry, material, capacity);
        configureMesh(mesh, type, batch, capacity);
        batch.mesh = mesh;
        this.group.add(mesh);
        entry = {
          key,
          type,
          batch,
          mesh,
          geometry: resolved.geometry,
          owned: resolved.owned,
          capacity,
          packSig: 0,
          packedOrder: [],
          packedCount: -1,
          hiddenCount: -1,
          atlasCount: ATLAS_TYPES.has(type) ? needed : -1,
          skipped: false,
        };
        this.entries.set(key, entry);
        fresh = true;
      } else if (entry.capacity < needed) {
        const capacity = Math.max(16, Math.ceil(needed * 1.2), Math.ceil(entry.capacity * 1.5));
        const resolved = ATLAS_TYPES.has(type)
          ? resolveBatchGeometry(type, batch)
          : { geometry: entry.geometry, owned: entry.owned };
        const mesh = new InstancedMesh(resolved.geometry, material, capacity);
        configureMesh(mesh, type, batch, capacity);
        this.removeMesh(entry.mesh);
        if (entry.owned && entry.geometry !== resolved.geometry) entry.geometry.dispose();
        entry.mesh = mesh;
        entry.geometry = resolved.geometry;
        entry.owned = resolved.owned;
        entry.capacity = capacity;
        entry.atlasCount = ATLAS_TYPES.has(type) ? needed : entry.atlasCount;
        batch.mesh = mesh;
        this.group.add(mesh);
        fresh = true;
      }

      if (ATLAS_TYPES.has(type) && entry.atlasCount !== needed) {
        const resolved = resolveBatchGeometry(type, batch);
        if (entry.owned && entry.geometry !== resolved.geometry) entry.geometry.dispose();
        entry.geometry = resolved.geometry;
        entry.owned = resolved.owned;
        entry.mesh.geometry = resolved.geometry;
        entry.atlasCount = needed;
        fresh = true;
      }

      const visible: number[] = [];
      const hidden: number[] = [];
      const allIds = new Int32Array(needed);
      let sig = 2166136261;
      for (let k = 0; k < needed; k += 1) {
        const item = items[k];
        const part = itemParts.get(item);
        const dead = !!(part && part.dead && !(clusterParts && clusterParts.has(part)));
        if (dead) hidden.push(k);
        else visible.push(k);
        const id = itemIdOf(item);
        allIds[k] = id;
        sig = Math.imul(sig ^ id, 16777619);
        sig = Math.imul(sig ^ (dead ? 1 : 0), 16777619);
        if (item.c !== undefined) sig = Math.imul(sig ^ 3, 16777619);
      }

      const mesh = entry.mesh;
      const expectedCount = Math.min(visible.length, entry.capacity);
      const skip =
        !fresh &&
        !opts.force &&
        entry.packSig === sig &&
        entry.packedCount === visible.length &&
        entry.hiddenCount === hidden.length &&
        mesh.count === expectedCount &&
        mesh.geometry === entry.geometry;

      if (!skip) {
        let w = 0;
        for (const k of visible) {
          const item = items[k];
          mesh.setMatrixAt(w, item.m);
          if (item.c !== undefined) mesh.setColorAt(w, item.c);
          item.i = w;
          item.b = batch;
          w += 1;
        }
        let h = w;
        for (const k of hidden) {
          const item = items[k];
          mesh.setMatrixAt(h, ZERO_MATRIX);
          if (item.c !== undefined) mesh.setColorAt(h, item.c);
          item.i = h;
          item.b = batch;
          h += 1;
        }
        batch.packed = true;
        (batch as unknown as { __filledCount?: number }).__filledCount = w;
        mesh.count = Math.min(w, entry.capacity);

        const orderIds: number[] = new Array(needed);
        for (let i = 0; i < visible.length; i += 1) orderIds[i] = allIds[visible[i]];
        for (let i = 0; i < hidden.length; i += 1) {
          orderIds[visible.length + i] = allIds[hidden[i]];
        }
        let rangeStart = 0;
        let rangeEnd = needed;
        if (!fresh && entry.packedOrder.length > 0) {
          const prev = entry.packedOrder;
          const n = Math.max(prev.length, needed);
          let first = -1;
          let last = -1;
          for (let i = 0; i < n; i += 1) {
            if (prev[i] !== orderIds[i]) {
              if (first < 0) first = i;
              last = i;
            }
          }
          if (first < 0) {
            rangeStart = 0;
            rangeEnd = 0;
          } else {
            rangeStart = first;
            rangeEnd = last + 1;
          }
        }
        this.uploadRanges(mesh, fresh, rangeStart, rangeEnd, w, needed);

        entry.packSig = sig;
        entry.packedOrder = orderIds;
        entry.packedCount = visible.length;
        entry.hiddenCount = hidden.length;
      }

      const geo = entry.geometry;
      const index = geo.index;
      const pos = geo.attributes.position;
      const verts = index ? index.count : pos ? pos.count : 0;
      meshes += 1;
      instances += mesh.count;
      packedTotal += entry.packedCount;
      hiddenTotal += entry.hiddenCount;
      fullTotal += needed;
      triangles += Math.floor(verts / 3) * mesh.count;
    }

    for (const [key, entry] of [...this.entries.entries()]) {
      if (liveKeys.has(key)) continue;
      this.disposeEntry(entry);
      this.entries.delete(key);
    }

    this.lastSkippedBatches = skippedBatches;
    return {
      meshes,
      instances,
      packed: packedTotal,
      hidden: hiddenTotal,
      full: fullTotal,
      skippedBatches,
      triangles,
    };
  }

  private uploadRanges(
    mesh: InstancedMesh,
    fresh: boolean,
    rangeStart: number,
    rangeEnd: number,
    visibleCount: number,
    needed: number,
  ): void {
    if (mesh.instanceMatrix) {
      if (fresh) {
        mesh.instanceMatrix.needsUpdate = true;
      } else {
        const attr = mesh.instanceMatrix as unknown as {
          clearUpdateRanges?: () => void;
          addUpdateRange?: (start: number, count: number) => void;
        };
        attr.clearUpdateRanges?.();
        let added = false;
        const v0 = Math.max(0, rangeStart);
        const v1 = Math.min(visibleCount, rangeEnd);
        if (v1 > v0) {
          attr.addUpdateRange?.(v0 * 16, (v1 - v0) * 16);
          added = true;
        }
        const h0 = Math.max(visibleCount, rangeStart);
        const h1 = Math.min(needed, rangeEnd);
        if (h1 > h0) {
          attr.addUpdateRange?.(h0 * 16, (h1 - h0) * 16);
          added = true;
        }
        if (added) mesh.instanceMatrix.needsUpdate = true;
      }
    }
    if (mesh.instanceColor && visibleCount > 0) {
      if (fresh) {
        mesh.instanceColor.needsUpdate = true;
      } else {
        const attr = mesh.instanceColor as unknown as {
          clearUpdateRanges?: () => void;
          addUpdateRange?: (start: number, count: number) => void;
        };
        attr.clearUpdateRanges?.();
        const c0 = Math.max(0, rangeStart);
        const c1 = Math.min(visibleCount, rangeEnd);
        if (c1 > c0) {
          attr.addUpdateRange?.(c0 * 3, (c1 - c0) * 3);
          mesh.instanceColor.needsUpdate = true;
        }
      }
    }
  }

  private removeMesh(mesh: InstancedMesh): void {
    mesh.removeFromParent();
    mesh.dispose();
  }

  private disposeEntry(entry: MeshEntry): void {
    this.removeMesh(entry.mesh);
    if (entry.owned) entry.geometry.dispose();
  }

  meshOf(key: string): InstancedMesh | undefined {
    return this.entries.get(key)?.mesh;
  }

  entryOf(key: string): { mesh: InstancedMesh; packedCount: number; hiddenCount: number } | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    return { mesh: entry.mesh, packedCount: entry.packedCount, hiddenCount: entry.hiddenCount };
  }

  stats(): BatchRenderStats {
    let meshes = 0;
    let instances = 0;
    let packed = 0;
    let hidden = 0;
    let full = 0;
    let triangles = 0;
    for (const entry of this.entries.values()) {
      if (entry.skipped) continue;
      const geo = entry.geometry;
      const index = geo.index;
      const pos = geo.attributes.position;
      const verts = index ? index.count : pos ? pos.count : 0;
      meshes += 1;
      instances += entry.mesh.count;
      packed += entry.packedCount;
      hidden += entry.hiddenCount;
      full += entry.batch.items?.length ?? 0;
      triangles += Math.floor(verts / 3) * entry.mesh.count;
    }
    return {
      meshes,
      instances,
      packed,
      hidden,
      full,
      skippedBatches: this.lastSkippedBatches,
      triangles,
    };
  }

  static isJpAtlasType(type: string): boolean {
    return JP_ATLAS_FALLBACK_TYPES.has(type);
  }

  dispose(): void {
    for (const entry of this.entries.values()) this.disposeEntry(entry);
    this.entries.clear();
  }
}
