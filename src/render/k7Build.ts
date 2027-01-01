/** K7 合批装配共享纯模块（K7Layer 与 K7TileHost 共用单源；resolver 由自研 gen/render 提供）。 */
import { Color, DoubleSide, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, type Material } from "three";
import { k7BlockDone } from "../core/k7Destroy";
import { NO_PROJECT_SET } from "../gen/building/part";
import { FLOOR_H } from "../gen/layout";
import {
  ATLAS_TYPES,
  resolveBatchGeometry as resolveGenGeometry,
  resolveBatchMaterial,
  type GeometryResolution,
} from "../gen/render/resolver";
import { lowpolyGeometryResolution } from "./lowpoly";

export { ATLAS_TYPES };

const RENDER_ORDER_BY_TYPE: Record<string, number> = { glass: 3, pane: 2 };
const DYNAMIC_MATRIX_TYPES = new Set(["ped", "car", "wall"]);

export function resolveBatchGeometry(type: string, batch: unknown): GeometryResolution {
  const low = lowpolyGeometryResolution(type, batch as any);
  return low ?? resolveGenGeometry(type, batch as any);
}

function fallbackMaterialFor(city: any): Material {
  let mat = city.__k7FallbackMat as MeshBasicMaterial | undefined;
  if (!mat) {
    mat = new MeshBasicMaterial({ color: 0xf0e6d2 });
    city.__k7FallbackMat = mat;
  }
  return mat;
}

// branch-justification: 低模 shoji/light/ncTube/shade/jpDrum/jpCap 为薄片/单面代理，wall 为顶+对角竖面，tile/concrete 为 6-tri 开侧盒，均需双面渲染
const K7_DOUBLE_SIDE_TYPES = ["shoji", "light", "wall", "ncTube", "shade", "jpDrum", "jpCap", "tile", "concrete"] as const;
const K7_DOUBLE_SIDE_TYPE_SET: ReadonlySet<string> = new Set(K7_DOUBLE_SIDE_TYPES);

export function applyK7MaterialSideRules(mats: Record<string, Material | undefined> | null | undefined): void {
  if (!mats) return;
  for (const type of K7_DOUBLE_SIDE_TYPES) {
    const mat = resolveBatchMaterial(mats, type) ?? mats[type];
    if (!mat) continue;
    const m = mat as Material & { side?: number };
    if (m.side !== DoubleSide) m.side = DoubleSide;
  }
}

function materialFor(city: any, type: string): Material {
  const mat = resolveBatchMaterial(city.mats ?? {}, type, fallbackMaterialFor(city)) ?? fallbackMaterialFor(city);
  if (K7_DOUBLE_SIDE_TYPE_SET.has(type)) {
    const m = mat as Material & { side?: number };
    if (m.side !== DoubleSide) m.side = DoubleSide;
  }
  return mat;
}

// SF-L1C #4：已破坏 part 的 item 必须保持零矩阵（gen break() 把实例矩阵置零），
// 回填时若原样写回 item.m 会让被打掉的构件在下次 batch sync/扩容时重现整栋。
export function collectDeadItems(city: any, pending?: readonly any[]): Set<unknown> | null {
  const parts = city?.parts;
  if (!Array.isArray(parts)) return null;
  let dead: Set<unknown> | null = null;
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
        // branch-justification: A6 只对瞬死块（非 staged、全死且 pending 未清）保留 dead 件渲染直到交接；
        // staged 渐进块保持逐帧 dead 过滤（stomp 视觉不变）。
        held = allDead && block.__k7Staged !== true && !k7BlockDone(block, pending);
        heldBlocks.set(block, held);
      }
      if (held) continue;
    }
    for (const it of p.items ?? []) {
      if (!dead) dead = new Set();
      dead.add(it);
    }
  }
  return dead;
}

export function collectDeadItemsCached(city: any, pending?: readonly any[]): Set<unknown> | null {
  const ver = city?.__k7DeadVer;
  if (typeof ver !== "number") return collectDeadItems(city, pending);
  if (city.__k7DeadCacheVer === ver && city.__k7DeadCacheLoaded === true) return city.__k7DeadCache;
  const dead = collectDeadItems(city, pending);
  city.__k7DeadCacheVer = ver;
  city.__k7DeadCache = dead;
  city.__k7DeadCacheLoaded = true;
  return dead;
}

const ZERO_MATRIX_FALLBACK = { elements: new Float32Array(16) };
export const ZERO_PACK_MATRIX = new Matrix4().makeScale(0, 0, 0);

function zeroMatrixFor(item: { m?: any }): unknown {
  const m = item?.m;
  if (m && typeof m.clone === "function") {
    const z = m.clone();
    if (typeof z.makeScale === "function") return z.makeScale(0, 0, 0);
  }
  return ZERO_MATRIX_FALLBACK;
}

// tier0–4 共用 host batch（keep-level 过滤，0 新 mesh）：level 1=k7-low 19 型，2..4 逐级收窄到墙材+屋顶。
export const K7_HOST_MAX_TIER = 3;
export const K7_HOST_TIER_COUNT = K7_HOST_MAX_TIER + 1;
export const K7_LOD_DROP_PART_KINDS: ReadonlySet<string> = new Set(["slab"]);
export const K7_LOD_KEEP_LEVELS: readonly ReadonlySet<string>[] = [
  new Set<string>(),
  new Set([
    "stone",
    "concrete",
    "redbrick",
    "stucco",
    "tile",
    "wall",
    "pane",
    "glass",
    "roof",
    "gable",
    "hip",
    "sign",
    "shopSigns",
    "trim",
    "shoji",
    "chochin",
    "canopy",
    "canopyL",
    "canopyR",
    "izakaya",
    "torii",
    "snowPeak",
    "ncDrum",
    "ncRing",
    "ncTube",
    "ncTall",
    "ncPrint",
    "ncAd",
    "belfry",
    "pavilion",
    "florist",
    "pendant",
    "shade",
    "jpCap",
    "jpDrum",
    "jpRibbon",
  ]),
  new Set([
    "stone",
    "concrete",
    "redbrick",
    "stucco",
    "tile",
    "wall",
    "pane",
    "glass",
    "roof",
    "gable",
    "hip",
    "shoji",
    "canopy",
    "canopyL",
    "canopyR",
    "chochin",
    "izakaya",
    "torii",
    "snowPeak",
    "ncDrum",
    "ncRing",
    "ncTube",
    "ncTall",
    "ncPrint",
    "ncAd",
    "belfry",
    "pavilion",
    "florist",
    "pendant",
    "shade",
    "jpCap",
    "jpDrum",
    "jpRibbon",
  ]),
  new Set([
    "stone",
    "concrete",
    "redbrick",
    "stucco",
    "tile",
    "wall",
    "roof",
    "gable",
    "hip",
    "torii",
    "snowPeak",
    "ncDrum",
    "ncRing",
    "ncTube",
    "ncTall",
    "ncPrint",
    "ncAd",
    "belfry",
    "pavilion",
    "florist",
    "pendant",
    "shade",
    "jpCap",
    "jpDrum",
    "jpRibbon",
  ]),
];
const K7_EXTERIOR_MIN_OFFSET = 8.4;

export function isK7ExteriorPart(
  part: { x?: number; y?: number; z?: number },
  block: { x?: number; z?: number; floors?: number },
): boolean {
  const px = Number(part?.x ?? 0);
  const py = Number(part?.y ?? 0);
  const pz = Number(part?.z ?? 0);
  const bx = Number(block?.x ?? 0);
  const bz = Number(block?.z ?? 0);
  const floors = Number(block?.floors ?? 0);
  const dx = px - bx;
  const dz = pz - bz;
  return (
    (dx < 0 ? -dx : dx) >= K7_EXTERIOR_MIN_OFFSET ||
    (dz < 0 ? -dz : dz) >= K7_EXTERIOR_MIN_OFFSET ||
    py >= floors * FLOOR_H
  );
}

/** 0=仅 tier0 全量可见（非外立面/slab/不在白名单）；1..4=可保留到 tier<=该档（越大越精简）。 */
export function k7LodKeepLevelOf(
  part: { kind?: string; x?: number; y?: number; z?: number },
  block: { x?: number; z?: number; floors?: number },
  itemType?: unknown,
  item?: { m?: { elements?: ArrayLike<number> } } | null,
): number {
  if (K7_LOD_DROP_PART_KINDS.has(String(part?.kind ?? ""))) return 0;
  if (!isK7ExteriorPart(part, block)) return 0;
  const type = String(itemType ?? "");
  let level = 0;
  for (let l = 3; l >= 1; l -= 1) {
    if (K7_LOD_KEEP_LEVELS[l].has(type)) {
      level = l;
      break;
    }
  }
  // branch-justification: trim 是 gen 冻结 item type 数据枚举键（同 K7_LOD_KEEP_LEVELS 白名单）；首层 trim 保留到 tier2 的规则无法配置化，只能按枚举字面量判定。
  if (level === 1 && type === "trim") {
    const y = Number(item?.m?.elements?.[13] ?? 0);
    if (y >= 3 * FLOOR_H) level = 0;
  }
  return level;
}

function configureMesh(mesh: any, type: string, batch: any, capacity: number): void {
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
  mesh.__capacity = capacity;
}

export function buildK7Meshes(
  city: any,
  group: { add: (mesh: any) => unknown },
  skipFill = false,
): { meshes: any[]; ownedGeometries: Set<unknown> } {
  const meshes: any[] = [];
  const ownedGeometries = new Set<unknown>();
  const deadItems = collectDeadItems(city);
  for (const [key, batch] of Object.entries<any>(city.batches)) {
    const type: string = batch.type;
    const { geometry, owned } = resolveBatchGeometry(type, batch);
    if (owned) ownedGeometries.add(geometry);
    // 留 20% 容量余量：快速移动时相邻窗口 block 构件数有波动，避免每次越界都扩容整块 instance 缓冲
    const capacity = Math.max(1, Math.ceil(batch.items.length * 1.2));
    const mesh = new InstancedMesh(geometry as any, materialFor(city, type), capacity);
    configureMesh(mesh, type, batch, capacity);
    batch.mesh = mesh;
    batch.__k7Pack = true;
    batch.__key = key;
    batch.__geometry = geometry;
    batch.__owned = owned;
    batch.__atlasCount = ATLAS_TYPES.has(type) ? batch.items.length : -1;
    batch.__synced = batch.items.length;
    if (!skipFill) {
      for (let k = 0; k < batch.items.length; k += 1) {
        const item = batch.items[k];
        mesh.setMatrixAt(k, deadItems && deadItems.has(item) ? (zeroMatrixFor(item) as any) : item.m);
        mesh.setColorAt(k, item.c);
      }
      batch.__filledCount = batch.items.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    mesh.count = batch.items.length;
    group.add(mesh);
    meshes.push(mesh);
  }
  return { meshes, ownedGeometries };
}

/** 层视图：block/id → tier（0..4 由 host batch 渲染；>=5 不渲染）与选中候选的视锥可见位。 */
export interface K7LodView {
  tierOf(id: number): number;
  visibleOf(id: number): boolean;
}

/** 可选第 6 参：带 block 列表的 LOD 打包上下文（host 传入；缺省=全可见 tier0 旧行为）。 */
export interface K7PackLod extends K7LodView {
  blocks?: ReadonlyArray<any>;
  incremental?: boolean;
  appendOnly?: boolean;
}

export interface K7PackResult {
  mesh: any;
  replaced: any | null;
  packed: number;
  hidden: number;
  culled: number;
  lowDropped: number;
  lowLeaks: number;
  visits: number;
  hiddenRedirects: number;
  packedByTier: number[];
  trisByTier: number[];
  uploaded: boolean;
  incremental: boolean;
  changedSlots: number;
  visitBound: number;
}

export function trianglesPerInstanceOf(geometry: any): number {
  const pos = geometry?.attributes?.position;
  const idx = geometry?.index;
  const verts = idx?.count ?? pos?.count ?? 0;
  return Math.floor(verts / 3);
}

function resolveBatchGeometryFor(
  city: any,
  batch: any,
  type: string,
  needed: number,
  ownedGeometries: Set<unknown>,
): any {
  let geometry = batch.__geometry;
  if (!geometry || (ATLAS_TYPES.has(type) && batch.__atlasCount !== needed)) {
    const safeItems = ((batch.items ?? []) as any[]).map((it, idx) => ({ i: idx, rect: it?.rect }));
    const resolved = resolveBatchGeometry(type, { type, items: safeItems } as any);
    if (geometry && batch.__owned && geometry !== resolved.geometry) {
      ownedGeometries.delete(geometry);
      (geometry as { dispose?: () => void }).dispose?.();
    }
    geometry = resolved.geometry;
    batch.__owned = resolved.owned;
    if (resolved.owned) ownedGeometries.add(geometry);
    batch.__geometry = geometry;
    batch.__atlasCount = ATLAS_TYPES.has(type) ? needed : -1;
  }
  return geometry;
}

function k7Dbg(): any {
  return { reasons: {} };
}

function incFail(_reason: string): null {
  return null;
}

function ensurePackMesh(
  city: any,
  group: { add: (mesh: any) => unknown },
  batch: any,
  type: string,
  geometry: any,
  needed: number,
  minCapacity: number,
): { mesh: any; replaced: any | null; freshMesh: boolean; slotsPreserved: boolean } {
  let mesh = batch.mesh;
  let replaced: any | null = null;
  let freshMesh = false;
  let slotsPreserved = false;
  const cap = mesh ? (mesh.__capacity ?? mesh.instanceMatrix?.count ?? 0) : 0;
  if (!mesh || cap < needed || cap < minCapacity || (mesh.count ?? 0) > cap) {
    freshMesh = true;
    const nextCap = Math.max(16, Math.ceil(needed * 1.2) + 1, minCapacity, Math.ceil(cap * 1.5));
    const next = new InstancedMesh(geometry as any, materialFor(city, type), nextCap);
    configureMesh(next, type, batch, nextCap);
    const d = k7Dbg();
    d.fresh = (d.fresh ?? 0) + 1;
    if (mesh && (mesh.geometry === geometry || ATLAS_TYPES.has(type)) && mesh.instanceMatrix?.array && next.instanceMatrix?.array) {
      d.copied = (d.copied ?? 0) + 1;
      const oldMat = mesh.instanceMatrix.array as Float32Array;
      const newMat = next.instanceMatrix.array as Float32Array;
      newMat.set(oldMat.subarray(0, Math.min(oldMat.length, newMat.length)));
      const oldCol = mesh.instanceColor?.array as Float32Array | undefined;
      if (oldCol && oldCol.length > 0) {
        next.setColorAt(0, WHITE_INSTANCE_COLOR);
        const newCol = next.instanceColor?.array as Float32Array | undefined;
        if (newCol) newCol.set(oldCol.subarray(0, Math.min(oldCol.length, newCol.length)));
        if (next.instanceColor) next.instanceColor.needsUpdate = true;
      }
      next.count = Math.min(mesh.count ?? 0, nextCap);
      next.instanceMatrix.needsUpdate = true;
      slotsPreserved = true;
    }
    if (mesh) {
      replaced = mesh;
      mesh.removeFromParent?.();
      mesh.dispose?.();
      mesh.instanceColor?.dispose?.();
    }
    group.add(next);
    batch.mesh = next;
    mesh = next;
  } else if (mesh.geometry !== geometry) {
    mesh.geometry = geometry;
    freshMesh = true;
  }
  return { mesh, replaced, freshMesh, slotsPreserved };
}

const WHITE_INSTANCE_COLOR = new Color(1, 1, 1);

function applyMergedUploadRanges(
  mesh: any,
  freshMesh: boolean,
  w: number,
  needed: number,
  rangeStart: number,
  rangeEnd: number,
  hiddenSlot: number,
): boolean {
  let uploaded = false;
  if (mesh.instanceMatrix && w > 0) {
    if (freshMesh) {
      mesh.instanceMatrix.needsUpdate = true;
      uploaded = true;
    } else {
      mesh.instanceMatrix.clearUpdateRanges?.();
      let added = false;
      const v0 = Math.max(0, rangeStart);
      const v1 = Math.min(w, rangeEnd);
      if (v1 > v0) {
        mesh.instanceMatrix.addUpdateRange?.(v0 * 16, (v1 - v0) * 16);
        added = true;
      }
      const h0 = Math.max(w, rangeStart);
      const h1 = Math.min(needed, rangeEnd);
      if (h1 > h0) {
        mesh.instanceMatrix.addUpdateRange?.(h0 * 16, (h1 - h0) * 16);
        added = true;
      }
      if (hiddenSlot >= 0 && hiddenSlot < (mesh.__capacity ?? needed + 1)) {
        mesh.instanceMatrix.addUpdateRange?.(hiddenSlot * 16, 16);
        added = true;
      }
      if (added) {
        mesh.instanceMatrix.needsUpdate = true;
        uploaded = true;
      }
    }
  }
  if (mesh.instanceColor && w > 0) {
    if (freshMesh) {
      mesh.instanceColor.needsUpdate = true;
      uploaded = true;
    } else {
      mesh.instanceColor.clearUpdateRanges?.();
      const c0 = Math.max(0, rangeStart);
      const c1 = Math.min(w, rangeEnd);
      if (c1 > c0) {
        mesh.instanceColor.addUpdateRange?.(c0 * 3, (c1 - c0) * 3);
        mesh.instanceColor.needsUpdate = true;
        uploaded = true;
      }
    }
  }
  return uploaded;
}

function packBatchMeshLegacy(
  city: any,
  group: { add: (mesh: any) => unknown },
  key: string,
  ownedGeometries: Set<unknown>,
  deadItems: Set<unknown> | null,
  batch: any,
): K7PackResult | null {
  const type: string = batch.type;
  const items = (batch.items ?? []) as Array<{ m: any; c?: any; b?: any; __k7Slot?: number }>;
  const needed = items.length;
  const geometry = resolveBatchGeometryFor(city, batch, type, needed, ownedGeometries);
  const { mesh, replaced, freshMesh } = ensurePackMesh(city, group, batch, type, geometry, needed, 1);
  const visible: number[] = [];
  const hidden: number[] = [];
  const allIds = new Int32Array(needed);
  const slotRev = (batch.__slotRev ?? 0) >>> 0;
  let sig = 2166136261;
  sig = Math.imul(sig ^ slotRev, 16777619);
  const slumping = city?.fx?.rubble?.slumping as Map<any, { mat?: any }> | undefined;
  const slumpTmp = new Matrix4();
  for (let k = 0; k < needed; k += 1) {
    const it = items[k];
    const dead = deadItems ? deadItems.has(it) : false;
    if (dead) hidden.push(k);
    else visible.push(k);
    const id = packItemIdOf(it);
    allIds[k] = id;
    sig = Math.imul(sig ^ id, 16777619);
    sig = Math.imul(sig ^ (dead ? 1 : 0), 16777619);
    if (it.c !== undefined) sig = Math.imul(sig ^ 3, 16777619);
  }
  const trisPerInst = trianglesPerInstanceOf(geometry);
  const capNow = mesh.__capacity ?? mesh.instanceMatrix?.count ?? 0;
  if (
    !freshMesh &&
    batch.__packSig === sig &&
    batch.__packedCount === visible.length &&
    mesh.__capacity !== undefined &&
    mesh.count === Math.min(visible.length, capNow)
  ) {
    batch.__synced = needed;
    batch.__key = key;
    batch.__packRev = slotRev;
    batch.__packedByTier = batch.__packedByTier ?? new Array<number>(K7_HOST_TIER_COUNT).fill(0);
    batch.__trisByTier = batch.__trisByTier ?? new Array<number>(K7_HOST_TIER_COUNT).fill(0);
    batch.__packedByTier[0] = visible.length;
    batch.__trisByTier[0] = visible.length * trisPerInst;
    return {
      mesh,
      replaced: null,
      packed: visible.length,
      hidden: hidden.length,
      culled: 0,
      lowDropped: 0,
      lowLeaks: 0,
      visits: needed,
      hiddenRedirects: 0,
      packedByTier: batch.__packedByTier,
      trisByTier: batch.__trisByTier,
      uploaded: false,
      incremental: false,
      changedSlots: 0,
      visitBound: 0,
    };
  }
  let w = 0;
  for (const k of visible) {
    const it = items[k];
    const partIndex = (it as { __k7PartIndex?: number }).__k7PartIndex;
    const block = partIndex != null ? city?.parts?.[partIndex]?.b : undefined;
    const sagMat = block ? slumping?.get(block)?.mat : undefined;
    mesh.setMatrixAt(w, sagMat?.elements ? (slumpTmp.multiplyMatrices(sagMat, it.m) as any) : it.m);
    if (it.c !== undefined) mesh.setColorAt(w, it.c);
    it.__k7Slot = w;
    it.b = batch;
    w += 1;
  }
  let h = w;
  for (const k of hidden) {
    const it = items[k];
    mesh.setMatrixAt(h, zeroMatrixFor(it) as any);
    it.__k7Slot = h;
    it.b = batch;
    h += 1;
  }
  batch.__filledCount = w;
  const capAfter = mesh.__capacity ?? mesh.instanceMatrix?.count ?? w;
  mesh.count = Math.min(w, capAfter);
  const orderIds = new Array<number>(needed);
  for (let i = 0; i < visible.length; i += 1) orderIds[i] = allIds[visible[i]];
  for (let i = 0; i < hidden.length; i += 1) orderIds[visible.length + i] = allIds[hidden[i]];
  let rangeStart = 0;
  let rangeEnd = needed;
  if (!freshMesh && Array.isArray(batch.__packedOrder)) {
    const prev = batch.__packedOrder as number[];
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
  if (mesh.instanceMatrix && w > 0) {
    if (freshMesh) {
      mesh.instanceMatrix.needsUpdate = true;
    } else {
      mesh.instanceMatrix.clearUpdateRanges?.();
      let added = false;
      const v0 = Math.max(0, rangeStart);
      const v1 = Math.min(w, rangeEnd);
      if (v1 > v0) {
        mesh.instanceMatrix.addUpdateRange?.(v0 * 16, (v1 - v0) * 16);
        added = true;
      }
      const h0 = Math.max(w, rangeStart);
      const h1 = Math.min(needed, rangeEnd);
      if (h1 > h0) {
        mesh.instanceMatrix.addUpdateRange?.(h0 * 16, (h1 - h0) * 16);
        added = true;
      }
      if (added) mesh.instanceMatrix.needsUpdate = true;
    }
  }
  if (mesh.instanceColor && w > 0) {
    if (freshMesh) {
      mesh.instanceColor.needsUpdate = true;
    } else {
      mesh.instanceColor.clearUpdateRanges?.();
      const c0 = Math.max(0, rangeStart);
      const c1 = Math.min(w, rangeEnd);
      if (c1 > c0) {
        mesh.instanceColor.addUpdateRange?.(c0 * 3, (c1 - c0) * 3);
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }
  batch.__packSig = sig;
  batch.__packedOrder = orderIds;
  batch.__synced = needed;
  batch.__packRev = slotRev;
  batch.__packedCount = w;
  batch.__key = key;
  batch.__packedByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
  batch.__trisByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0);
  batch.__packedByTier[0] = w;
  batch.__trisByTier[0] = w * trisPerInst;
  return {
    mesh,
    replaced,
    packed: w,
    hidden: hidden.length,
    culled: 0,
    lowDropped: 0,
    lowLeaks: 0,
    visits: needed,
    hiddenRedirects: 0,
    packedByTier: batch.__packedByTier,
    trisByTier: batch.__trisByTier,
    uploaded: true,
    incremental: false,
    changedSlots: 0,
    visitBound: 0,
  };
}

function applyChangedSlotUploadRanges(mesh: any, changedSlots: number[], w: number): boolean {
  if (changedSlots.length === 0) return false;
  const sorted = [...new Set(changedSlots)].filter((s) => s >= 0 && s < w).sort((a, b) => a - b);
  if (sorted.length === 0) return false;
  const ranges: Array<[number, number]> = [];
  let start = sorted[0];
  let prev = start;
  for (let i = 1; i < sorted.length; i += 1) {
    const v = sorted[i];
    if (v <= prev + 1) {
      prev = v;
      continue;
    }
    ranges.push([start, prev + 1]);
    start = v;
    prev = v;
  }
  ranges.push([start, prev + 1]);
  let uploaded = false;
  if (mesh.instanceMatrix && w > 0) {
    mesh.instanceMatrix.clearUpdateRanges?.();
    let added = false;
    for (const [v0, v1] of ranges) {
      mesh.instanceMatrix.addUpdateRange?.(v0 * 16, (v1 - v0) * 16);
      added = true;
    }
    if (added) {
      mesh.instanceMatrix.needsUpdate = true;
      uploaded = true;
    }
  }
  if (mesh.instanceColor && w > 0) {
    mesh.instanceColor.clearUpdateRanges?.();
    let added = false;
    for (const [c0, c1] of ranges) {
      mesh.instanceColor.addUpdateRange?.(c0 * 3, (c1 - c0) * 3);
      added = true;
    }
    if (added) {
      mesh.instanceColor.needsUpdate = true;
      uploaded = true;
    }
  }
  return uploaded;
}

export function computeBatchDeadSigMap(
  batches: Iterable<any>,
  deadItems: Set<unknown> | null | undefined,
): Map<any, string> {
  const idsMap = computeBatchDeadIdMap(batches, deadItems);
  const out = new Map<any, string>();
  for (const [b, ids] of idsMap) out.set(b, deadIdSig(ids));
  return out;
}

export function computeBatchDeadIdMap(
  batches: Iterable<any>,
  deadItems: Set<unknown> | null | undefined,
): Map<any, number[]> {
  const targets = new Set<any>();
  for (const b of batches) if (b) targets.add(b);
  const per = new Map<any, number[]>();
  for (const b of targets) per.set(b, []);
  if (deadItems && targets.size > 0) {
    for (const it of deadItems) {
      const b = it ? (it as { b?: unknown }).b : undefined;
      if (b && targets.has(b)) {
        const ids = per.get(b);
        if (ids) ids.push(packItemIdOf(it as object));
      }
    }
  }
  return per;
}

function deadIdSigSorted(ids: number[]): string {
  if (ids.length === 0) return "";
  let h1 = 2166136261;
  let h2 = 0x9e3779b9;
  const mix = (v: number): void => {
    h1 = Math.imul(h1 ^ v, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (v + 0x9e3779b9), 0x85ebca6b) >>> 0;
  };
  mix(ids.length);
  for (let i = 0; i < ids.length; i += 1) mix(ids[i] >>> 0);
  return `${ids.length}:${h1.toString(16)}:${h2.toString(16)}`;
}

function deadIdSig(ids: number[]): string {
  if (ids.length === 0) return "";
  ids.sort((a, b) => a - b);
  return deadIdSigSorted(ids);
}

export function computeDeadSig(deadItems: Set<unknown> | null | undefined): string {
  if (!deadItems || deadItems.size === 0) return "";
  const ids = new Array<number>(deadItems.size);
  let di = 0;
  for (const it of deadItems) ids[di++] = packItemIdOf(it as object);
  return deadIdSig(ids);
}

export function batchDeadIds(batch: unknown, deadItems: Set<unknown> | null | undefined): number[] {
  if (!batch || !deadItems || deadItems.size === 0) return [];
  const ids: number[] = [];
  for (const it of deadItems) {
    if (it && (it as { b?: unknown }).b === batch) ids.push(packItemIdOf(it as object));
  }
  ids.sort((a, b) => a - b);
  return ids;
}

export function computeBatchDeadSig(batch: unknown, deadItems: Set<unknown> | null | undefined): string {
  return deadSigOfIds(batchDeadIds(batch, deadItems));
}

export function deadSigOfIds(ids: number[]): string {
  return deadIdSig(ids);
}

export function deadSigOfSortedIds(ids: number[]): string {
  return deadIdSigSorted(ids);
}

function packBatchMeshLodIncremental(
  city: any,
  key: string,
  batch: any,
  lod: K7PackLod,
  mesh: any,
  needed: number,
  trisPerInst: number,
  slotRev: number,
  hiddenSlot: number,
  deadItems: Set<unknown> | null,
  deadSig: string,
  deadVer?: number,
  appendOnly = false,
): K7PackResult | null {
  if (batch.__key !== key) return incFail("key");
  if (((batch.__packRev ?? 0) >>> 0) !== slotRev) return incFail("rev");
  if (!appendOnly && batch.__synced !== needed) {
    return incFail("synced");
  }
  const deadSweep = batch.__lodDeadNeedSweep === true;
  if (!deadSweep && batch.__lodDeadSig !== deadSig) return incFail("deadSig");
  if (!deadSweep && deadVer !== undefined && batch.__lodDeadVer !== deadVer) return incFail("deadVer");
  if (!Array.isArray(batch.__visibleItems)) return incFail("visible");
  // branch-justification: ①这是 JS `typeof` 类型校验（增量 pack 复用前检查 batch.__lodBlockState 是对象），不是按兵种/动作/角色名分支 ②类型检查只能用 typeof 字面量，无配置字段可替代
  if (!batch.__lodBlockState || typeof batch.__lodBlockState !== "object") return incFail("state");
  if (!Array.isArray(batch.__packedByTier) || !Array.isArray(batch.__trisByTier)) return incFail("tier");
  if (!batch.__lodLowDroppedByBlock || typeof batch.__lodLowDroppedByBlock !== "object") return incFail("lowDropped");
  if (mesh.__capacity === undefined) return incFail("capacity");
  const slumping = city?.fx?.rubble?.slumping as Map<any, { mat?: any }> | undefined;
  const slumpTmp = new Matrix4();
  const blocks = (lod.blocks ?? []) as any[];
  const stateMap: Record<number, number> = batch.__lodBlockState;
  let existingWithItems = 0;
  let blockWithItems = 0;
  for (let bi = 0; bi < blocks.length; bi += 1) {
    const block = blocks[bi];
    const arr = block?.__k7BatchItems?.[key] as Array<any> | undefined;
    if (!arr || arr.length === 0) continue;
    blockWithItems += 1;
    if ((block.__k7LodId as number) in stateMap) existingWithItems += 1;
    else if (!appendOnly) return incFail("newBlockNonAppend");
  }
  if (appendOnly) {
    if (existingWithItems !== Object.keys(stateMap).length) return incFail("mapMismatch");
  } else if (blockWithItems !== Object.keys(stateMap).length) {
    return incFail("blockMapMismatch");
  }

  const visible = batch.__visibleItems as any[];
  const packedByTier = batch.__packedByTier as number[];
  const trisByTier = batch.__trisByTier as number[];
  const lowDroppedByBlock = batch.__lodLowDroppedByBlock as Record<number, number>;
  const changedSlots: number[] = [];
  let visits = 0;
  let hiddenRedirects = 0;
  let visitBound = 0;
  // 回填重算过的 batch：本轮之前已有未 pack 的 dead 变化（非原地消隐），其 item 可能仍占可见槽。
  // 增量 oldVis 按当前 dead 过滤会漏掉它，故先按 dead 集清出可见槽（仅此类 batch 一次性执行）。
  if (batch.__lodDeadNeedSweep === true) {
    for (let k = visible.length - 1; k >= 0; k -= 1) {
      const it = visible[k];
      if (!deadItems || !deadItems.has(it)) continue;
      const last = visible.length - 1;
      if (k !== last) {
        const moved = visible[last];
        visible[k] = moved;
        moved.__k7Slot = k;
        mesh.setMatrixAt(k, moved.m);
        if (moved.c !== undefined) mesh.setColorAt(k, moved.c);
        changedSlots.push(k);
      }
      visible.pop();
      if (it.__k7Tier !== -1) {
        const oldTier = it.__k7Tier as number;
        packedByTier[oldTier] -= 1;
        trisByTier[oldTier] -= trisPerInst;
      }
      it.__k7Slot = hiddenSlot;
      it.__k7Tier = -1;
      it.b = batch;
      hiddenRedirects += 1;
      visits += 1;
      visitBound += 1;
    }
    batch.__lodDeadNeedSweep = false;
  }

  const scanInfo = (block: any, arr: any[], tier: number): { scan: any[]; useList: boolean } => {
    const list = tier > 0 ? (block.__k7BatchLodItems?.[key]?.[tier] as Array<any> | undefined) : undefined;
    const useList = tier > 0 && Array.isArray(list);
    return { scan: (useList ? list : arr) as any[], useList };
  };
  const visibleOfState = (block: any, arr: any[], state: number): any[] => {
    if (state <= 0) return [];
    const tier = state - 1;
    const { scan, useList } = scanInfo(block, arr, tier);
    const out: any[] = [];
    for (let k = 0; k < scan.length; k += 1) {
      const it = scan[k];
      if (deadItems && deadItems.has(it)) continue;
      if (tier > 0 && !useList && (it.__k7LodLevel ?? 0) < tier) continue;
      out.push(it);
    }
    return out;
  };
  const lowDroppedOfState = (block: any, arr: any[], state: number): number => {
    if (state <= 0) return 0;
    const tier = state - 1;
    if (tier === 0) return 0;
    const { scan, useList } = scanInfo(block, arr, tier);
    let dropped = block.__k7BatchLodDropped?.[key]?.[tier] ?? 0;
    if (!useList) {
      for (let k = 0; k < scan.length; k += 1) {
        if ((scan[k].__k7LodLevel ?? 0) < tier) dropped += 1;
      }
    }
    return dropped;
  };

  for (let bi = 0; bi < blocks.length; bi += 1) {
    const block = blocks[bi];
    const arr = block?.__k7BatchItems?.[key] as Array<any> | undefined;
    if (!arr || arr.length === 0) continue;
    const id = block.__k7LodId as number;
    block.__k7PackedSeq = ((block.__k7PackedSeq as number | undefined) ?? 0) + 1;
    // 块级单字段：块跨多 type 时被该块最后一次 pack 覆盖（跨 type 覆盖已知）；仅用于 repackSplit inc/full 分类指标，不影响落地正确性（落地由 packedSeq + packedTierOf 全 type 一致判定）
    block.__k7PackIncremental = true;
    let state = 0;
    if (lod.visibleOf(id)) {
      const tier = lod.tierOf(id);
      if (tier >= 0 && tier <= K7_HOST_MAX_TIER) state = 1 + tier;
    }
    if (!(id in stateMap)) {
      if (!appendOnly) return null;
      if (state === 0) {
        for (let k = 0; k < arr.length; k += 1) {
          const it = arr[k];
          it.__k7Slot = hiddenSlot;
          it.b = batch;
          it.__k7Tier = -1;
          hiddenRedirects += 1;
          visits += 1;
          visitBound += 1;
        }
        stateMap[id] = 0;
        lowDroppedByBlock[id] = 0;
        continue;
      }
      const tierNow = state - 1;
      const newLevelList = tierNow > 0 ? (block.__k7BatchLodItems?.[key]?.[tierNow] as Array<any> | undefined) : undefined;
      const newUseList = tierNow > 0 && Array.isArray(newLevelList);
      const newScan: any[] = newUseList ? (newLevelList as any[]) : arr;
      if (tierNow > 0) {
        for (let k = 0; k < arr.length; k += 1) {
          const it = arr[k];
          if ((it.__k7LodLevel ?? 0) >= tierNow) continue;
          it.__k7Slot = hiddenSlot;
          it.b = batch;
          it.__k7Tier = -1;
          hiddenRedirects += 1;
          visits += 1;
          visitBound += 1;
        }
      }
      for (let k = 0; k < newScan.length; k += 1) {
        const it = newScan[k];
        const dead = deadItems ? deadItems.has(it) : false;
        const keep = tierNow === 0 || (it.__k7LodLevel ?? 0) >= tierNow;
        visits += 1;
        visitBound += 1;
        if (dead || !keep) {
          it.__k7Slot = hiddenSlot;
          it.b = batch;
          it.__k7Tier = -1;
          continue;
        }
        const slot = visible.length;
        visible.push(it);
        mesh.setMatrixAt(slot, it.m);
        if (it.c !== undefined) mesh.setColorAt(slot, it.c);
        it.__k7Slot = slot;
        it.b = batch;
        it.__k7Tier = tierNow;
        packedByTier[tierNow] += 1;
        trisByTier[tierNow] += trisPerInst;
        changedSlots.push(slot);
      }
      stateMap[id] = state;
      lowDroppedByBlock[id] = lowDroppedOfState(block, arr, state);
      continue;
    }
    const prev = stateMap[id];
    if (prev === state) continue;
    const oldVis = visibleOfState(block, arr, prev);
    const newVis = visibleOfState(block, arr, state);
    visitBound += oldVis.length + newVis.length;
    const oldSet = new Set<any>(oldVis);
    const newSet = new Set<any>(newVis);
    for (let k = 0; k < oldVis.length; k += 1) {
      const it = oldVis[k];
      if (newSet.has(it)) continue;
      if (it.__k7Tier !== -1 && typeof it.__k7Slot === "number" && it.__k7Slot < visible.length) {
        const slot = it.__k7Slot as number;
        const last = visible.length - 1;
        if (slot !== last) {
          const moved = visible[last];
          visible[slot] = moved;
          moved.__k7Slot = slot;
          mesh.setMatrixAt(slot, moved.m);
          if (moved.c !== undefined) mesh.setColorAt(slot, moved.c);
          changedSlots.push(slot);
        }
        visible.pop();
      }
      if (it.__k7Tier !== -1) {
        const oldTier = it.__k7Tier as number;
        packedByTier[oldTier] -= 1;
        trisByTier[oldTier] -= trisPerInst;
      }
      it.__k7Slot = hiddenSlot;
      it.__k7Tier = -1;
      it.b = batch;
      hiddenRedirects += 1;
      visits += 1;
    }
    const tierNow = state - 1;
    for (let k = 0; k < newVis.length; k += 1) {
      const it = newVis[k];
      visits += 1;
      if (oldSet.has(it) && it.__k7Tier !== -1) {
        const prevTier = it.__k7Tier as number;
        if (prevTier !== tierNow) {
          packedByTier[prevTier] -= 1;
          trisByTier[prevTier] -= trisPerInst;
          packedByTier[tierNow] += 1;
          trisByTier[tierNow] += trisPerInst;
          it.__k7Tier = tierNow;
        }
        it.b = batch;
        continue;
      }
      const slot = visible.length;
      visible.push(it);
      mesh.setMatrixAt(slot, it.m);
      if (it.c !== undefined) mesh.setColorAt(slot, it.c);
      it.__k7Slot = slot;
      it.b = batch;
      it.__k7Tier = tierNow;
      packedByTier[tierNow] += 1;
      trisByTier[tierNow] += trisPerInst;
      changedSlots.push(slot);
    }
    stateMap[id] = state;
    lowDroppedByBlock[id] = lowDroppedOfState(block, arr, state);
  }

  if (slumping && slumping.size > 0) {
    for (const [sb, ss] of slumping) {
      const sagMat = ss?.mat;
      if (!sagMat?.elements) continue;
      const arr = (sb as any)?.__k7BatchItems?.[key] as Array<any> | undefined;
      if (!arr || arr.length === 0) continue;
      const sid = (sb as any).__k7LodId as number;
      const sst = stateMap[sid];
      if (!sst || sst <= 0) continue;
      const vis = visibleOfState(sb, arr, sst);
      visits += vis.length;
      visitBound += vis.length;
      for (let k = 0; k < vis.length; k += 1) {
        const it = vis[k];
        if (it.__k7Tier === -1 || typeof it.__k7Slot !== "number" || it.__k7Slot >= visible.length) continue;
        mesh.setMatrixAt(it.__k7Slot, slumpTmp.multiplyMatrices(sagMat, it.m) as any);
        changedSlots.push(it.__k7Slot);
      }
    }
  }

  const w = visible.length;
  const capAfter = mesh.__capacity ?? mesh.instanceMatrix?.count ?? w;
  mesh.setMatrixAt(Math.max(0, hiddenSlot), ZERO_PACK_MATRIX as any);
  mesh.count = Math.min(w, capAfter);
  let culled = 0;
  for (const k in stateMap) if (stateMap[k] === 0) culled += 1;
  let lowDropped = 0;
  for (const k in lowDroppedByBlock) lowDropped += lowDroppedByBlock[k] ?? 0;
  const uploaded = applyChangedSlotUploadRanges(mesh, changedSlots, w);
  batch.__packSig = undefined;
  batch.__packedOrder = undefined;
  batch.__synced = needed;
  batch.__packRev = slotRev;
  batch.__packedCount = w;
  batch.__filledCount = w;
  batch.__key = key;
  batch.__packedByTier = packedByTier;
  batch.__trisByTier = trisByTier;
  batch.__visibleItems = visible;
  batch.__lodLowDroppedByBlock = lowDroppedByBlock;
  if (deadVer !== undefined) {
    batch.__lodDeadVer = deadVer;
    batch.__lodDeadSeq = typeof (city as any)?.__k7DeadDirtySeq === "number" ? ((city as any).__k7DeadDirtySeq >>> 0) : 0; batch.__lodDeadUntrackedVer = typeof (city as any)?.__k7DeadUntrackedVer === "number" ? ((city as any).__k7DeadUntrackedVer >>> 0) : 0;
  }
  batch.__lodDeadDirtyBlocks = null;
  batch.__lodDeadDirtyParts = null;
  batch.__lastLowDropped = lowDropped;
  batch.__lastLowLeaks = 0;
  return {
    mesh,
    replaced: null,
    packed: w,
    hidden: needed - w,
    culled,
    lowDropped,
    lowLeaks: 0,
    visits,
    hiddenRedirects,
    packedByTier,
    trisByTier,
    uploaded,
    incremental: true,
    changedSlots: changedSlots.length,
    visitBound,
  };
}

function packAtlasBatchStatic2(
  city: any,
  key: string,
  batch: any,
  mesh: any,
  replaced: any | null,
  needed: number,
  trisPerInst: number,
  deadItems: Set<unknown> | null,
  lod: K7PackLod,
  deadSig: string,
  deadIds: number[] | undefined,
  deadVer: number | undefined,
  slotRev: number,
  hiddenSlot: number,
  freshMesh: boolean,
): K7PackResult {
  const items = (batch.items ?? []) as any[];
  const blocks = (lod.blocks ?? []) as any[];
  const slumping = city?.fx?.rubble?.slumping as Map<any, { mat?: any }> | undefined;
  const sagTmp = new Matrix4();
  const isAtlas = ATLAS_TYPES.has(key);
  if (isAtlas) {
    return packAtlasBatchStatic2(
      city,
      key,
      batch,
      mesh,
      replaced,
      needed,
      trisPerInst,
      deadItems,
      lod,
      deadSig,
      deadIds,
      deadVer,
      slotRev,
      hiddenSlot,
      freshMesh,
    );
  }
  const deadSweep = batch.__lodDeadNeedSweep === true;
  const appendOnly = lod.appendOnly === true;
  const fullScan = lod.incremental !== true || batch.__k7AtlasInited !== true || (!appendOnly && freshMesh);
  const stateMap: Record<number, number> = batch.__lodBlockState || (batch.__lodBlockState = {});
  const lowDroppedByBlock: Record<number, number> =
    batch.__lodLowDroppedByBlock || (batch.__lodLowDroppedByBlock = {});
  const packedByTier = Array.isArray(batch.__packedByTier)
    ? batch.__packedByTier
    : (batch.__packedByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0));
  const trisByTier = Array.isArray(batch.__trisByTier)
    ? batch.__trisByTier
    : (batch.__trisByTier = new Array<number>(K7_HOST_TIER_COUNT).fill(0));
  const seen = new Set<number>();
  const slotItems = Array.isArray(batch.__slotItems) ? batch.__slotItems : (batch.__slotItems = []);
  if (!Array.isArray(batch.__visibleItems)) batch.__visibleItems = [];
  batch.__packedOrder = undefined;
  const changedSlots: number[] = [];
  let changedMin = needed;
  let changedMax = -1;
  let visits = 0;
  let culled = 0;
  const markChanged = (slot: number): void => {
    if (fullScan) return;
    changedSlots.push(slot);
    if (slot < changedMin) changedMin = slot;
    if (slot > changedMax) changedMax = slot;
  };
  const prevSlotN = typeof batch.__atlasSlotN === "number" ? (batch.__atlasSlotN as number) : -1;
  if (fullScan) {
    if (prevSlotN !== needed) {
      for (let k = 0; k < needed; k += 1) items[k].__k7AtlasSlot = k;
      batch.__atlasSlotN = needed;
    }
    packedByTier.fill(0);
    trisByTier.fill(0);
    slotItems.length = needed;
    slotItems.fill(undefined);
    for (let k = 0; k < needed; k += 1) {
      const it = items[k];
      mesh.setMatrixAt(k, ZERO_PACK_MATRIX);
      it.__k7Slot = k;
      it.__k7Tier = -1;
      it.b = batch;
    }
    visits += needed;
    batch.__k7AtlasInited = true;
  } else if (prevSlotN !== needed) {
    const from = appendOnly && prevSlotN > 0 ? Math.min(prevSlotN, needed) : 0;
    if (from === 0 && prevSlotN > 0) {
      for (let k = 0; k < Math.min(prevSlotN, needed); k += 1) items[k].__k7AtlasSlot = k;
    }
    for (let k = from; k < needed; k += 1) {
      const it = items[k];
      it.__k7AtlasSlot = k;
      mesh.setMatrixAt(k, ZERO_PACK_MATRIX);
      it.__k7Slot = k;
      it.__k7Tier = -1;
      it.b = batch;
    }
    batch.__atlasSlotN = needed;
    visits += needed - from;
  }
  const assignTier = (it: any, slot: number, tier: number): void => {
    const old = (it.__k7Tier ?? -1) as number;
    if (old >= 0) {
      packedByTier[old] -= 1;
      trisByTier[old] -= trisPerInst;
    }
    if (tier >= 0) {
      packedByTier[tier] += 1;
      trisByTier[tier] += trisPerInst;
      slotItems[slot] = it;
    } else {
      slotItems[slot] = undefined;
    }
    it.__k7Tier = tier;
    it.__k7Slot = slot;
    it.b = batch;
  };
  if (!fullScan && deadSweep) {
    for (let k = 0; k < needed; k += 1) {
      const it = items[k];
      if ((it.__k7Tier ?? -1) >= 0 && deadItems && deadItems.has(it)) {
        const slot = it.__k7AtlasSlot as number;
        mesh.setMatrixAt(slot, ZERO_PACK_MATRIX);
        assignTier(it, slot, -1);
        markChanged(slot);
        visits += 1;
      }
    }
  }
  for (let bi = 0; bi < blocks.length; bi += 1) {
    const block = blocks[bi];
    const arr = block?.__k7BatchItems?.[key] as any[] | undefined;
    if (!arr || arr.length === 0) continue;
    const id = block.__k7LodId as number;
    seen.add(id);
    block.__k7PackedSeq = ((block.__k7PackedSeq as number | undefined) ?? 0) + 1;
    block.__k7PackIncremental = lod.incremental === true;
    let state = 0;
    if (lod.visibleOf(id)) {
      const tier = lod.tierOf(id);
      if (tier >= 0 && tier <= K7_HOST_MAX_TIER) state = 1 + tier;
    }
    const prev = stateMap[id];
    if (state === 0) {
      culled += 1;
      if (!fullScan && prev === 0) continue;
      if (!fullScan) {
        for (let ai = 0; ai < arr.length; ai += 1) {
          const it = arr[ai];
          visits += 1;
          if ((it.__k7Tier ?? -1) >= 0) {
            const slot = it.__k7AtlasSlot as number;
            mesh.setMatrixAt(slot, ZERO_PACK_MATRIX);
            assignTier(it, slot, -1);
            markChanged(slot);
          }
        }
      }
      stateMap[id] = 0;
      lowDroppedByBlock[id] = 0;
      continue;
    }
    if (!fullScan && prev === state) continue;
    const tier = state - 1;
    const sagMat = slumping?.get(block)?.mat;
    const hasSag = sagMat?.elements !== undefined && sagMat.elements !== null;
    let blockLow = 0;
    for (let ai = 0; ai < arr.length; ai += 1) {
      const it = arr[ai];
      visits += 1;
      const slot = it.__k7AtlasSlot as number;
      const dead = deadItems ? deadItems.has(it) : false;
      const keep = tier === 0 || (it.__k7LodLevel ?? 0) >= tier;
      if (!keep) blockLow += 1;
      const newTier = dead || !keep ? -1 : tier;
      const oldTier = (it.__k7Tier ?? -1) as number;
      if (newTier >= 0) {
        if (fullScan || newTier !== oldTier || hasSag) {
          const mat = hasSag ? sagTmp.multiplyMatrices(sagMat, it.m) : it.m;
          mesh.setMatrixAt(slot, mat);
          if (it.c !== undefined) mesh.setColorAt(slot, it.c);
          markChanged(slot);
        }
      } else if (fullScan || oldTier >= 0) {
        mesh.setMatrixAt(slot, ZERO_PACK_MATRIX);
        markChanged(slot);
      }
      if (newTier !== oldTier) assignTier(it, slot, newTier);
      else {
        it.__k7Slot = slot;
        it.b = batch;
      }
    }
    stateMap[id] = state;
    lowDroppedByBlock[id] = blockLow;
  }
  for (const idKey in stateMap) {
    if (!seen.has(Number(idKey))) delete stateMap[idKey];
  }
  for (const idKey in lowDroppedByBlock) {
    if (!seen.has(Number(idKey))) delete lowDroppedByBlock[idKey];
  }
  let lowDropped = 0;
  for (const idKey in lowDroppedByBlock) lowDropped += lowDroppedByBlock[idKey] ?? 0;
  let w = 0;
  for (let t = 0; t < K7_HOST_TIER_COUNT; t += 1) w += packedByTier[t] ?? 0;
  mesh.count = needed;
  if (fullScan) mesh.setMatrixAt(Math.max(0, hiddenSlot), ZERO_PACK_MATRIX);
  if (mesh.instanceMatrix) {
    mesh.instanceMatrix.clearUpdateRanges?.();
    if (fullScan || freshMesh) {
      mesh.instanceMatrix.needsUpdate = true;
    } else if (changedSlots.length > 0) {
      changedSlots.sort((a, b) => a - b);
      let start = changedSlots[0];
      let prev = start;
      for (let i = 1; i < changedSlots.length; i += 1) {
        const v = changedSlots[i];
        if (v === prev) continue;
        if (v === prev + 1) {
          prev = v;
          continue;
        }
        mesh.instanceMatrix.addUpdateRange?.(start * 16, (prev - start + 1) * 16);
        start = v;
        prev = v;
      }
      mesh.instanceMatrix.addUpdateRange?.(start * 16, (prev - start + 1) * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  if (fullScan && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  batch.__slotItems = slotItems;
  batch.__synced = needed;
  batch.__packRev = slotRev;
  batch.__packedCount = w;
  batch.__filledCount = w;
  batch.__key = key;
  batch.__lodLowDroppedByBlock = lowDroppedByBlock;
  batch.__lodDeadSig = deadSig;
  batch.__lodDeadNeedSweep = false;
  batch.__lodDeadDirtyBlocks = null;
  batch.__lodDeadDirtyParts = null;
  if (deadVer !== undefined) {
    batch.__lodDeadVer = deadVer;
    batch.__lodDeadSeq = typeof (city as any)?.__k7DeadDirtySeq === "number" ? ((city as any).__k7DeadDirtySeq >>> 0) : 0;
    batch.__lodDeadUntrackedVer = typeof (city as any)?.__k7DeadUntrackedVer === "number" ? ((city as any).__k7DeadUntrackedVer >>> 0) : 0;
    if (deadIds !== undefined) batch.__lodDeadIds = deadIds;
  } else if (deadIds === undefined) {
    batch.__lodDeadIds = batchDeadIds(batch, deadItems);
  }
  batch.__lastLowDropped = lowDropped;
  batch.__lastLowLeaks = 0;
  return {
    mesh,
    replaced: replaced ?? null,
    packed: w,
    hidden: needed - w,
    culled,
    lowDropped,
    lowLeaks: 0,
    visits,
    hiddenRedirects: 0,
    packedByTier,
    trisByTier,
    uploaded: fullScan || changedSlots.length > 0,
    incremental: lod.incremental === true,
    changedSlots: changedSlots.length,
    visitBound: visits,
  };
}

function packBatchMeshLod(
  city: any,
  group: { add: (mesh: any) => unknown },
  key: string,
  ownedGeometries: Set<unknown>,
  deadItems: Set<unknown> | null,
  batch: any,
  lod: K7PackLod,
): K7PackResult | null {
  const type: string = batch.type;
  const items = (batch.items ?? []) as Array<{ m: any; c?: any; b?: any; __k7Slot?: number }>;
  const needed = items.length;
  const geometry = resolveBatchGeometryFor(city, batch, type, needed, ownedGeometries);
  const { mesh, replaced, freshMesh, slotsPreserved } = ensurePackMesh(city, group, batch, type, geometry, needed, needed + 1);
  const trisPerInst = trianglesPerInstanceOf(geometry);
  const blocks = (lod.blocks ?? []) as any[];
  const canIncrementalMesh = !freshMesh || slotsPreserved;
  const hiddenSlot = (mesh.__capacity ?? needed + 1) - 1;
  const isAtlas = ATLAS_TYPES.has(type);
  const slotRev = (batch.__slotRev ?? 0) >>> 0;
  // deadSig：仅本 batch 自身 dead 项（长度 + 排序 id 的双 32 位 FNV，64-bit 口径）→ 字符串键；
  // 死集版本未变时复用 batch 缓存签名，只有版本变化后首次 pack 才 O(batch.items)
  const rawDeadVer = city?.__k7DeadVer;
  const deadVer: number | undefined = typeof rawDeadVer === "number" ? rawDeadVer >>> 0 : undefined;
  let deadSig: string;
  let deadIds: number[] | undefined;
  if (deadVer !== undefined && batch.__lodDeadVer === deadVer && typeof batch.__lodDeadSig === "string") {
    deadSig = batch.__lodDeadSig;
    if (Array.isArray(batch.__lodDeadIds)) deadIds = batch.__lodDeadIds;
  } else {
    deadIds = batchDeadIds(batch, deadItems);
    deadSig = deadSigOfIds(deadIds);
  }
  const deadSweep = batch.__lodDeadNeedSweep === true;
  if (lod.incremental === true && !isAtlas) {
    if (!canIncrementalMesh) {
      const d = k7Dbg();
      d.meshNotReusable = (d.meshNotReusable ?? 0) + 1;
    } else if (!(deadVer === undefined || batch.__lodDeadSig === deadSig || deadSweep)) {
      incFail("callerDeadSig");
    }
  }
  if (lod.incremental === true && canIncrementalMesh && !isAtlas) {
    if (deadVer === undefined || batch.__lodDeadSig === deadSig || deadSweep) {
      if (deadVer !== undefined) {
        batch.__lodDeadVer = deadVer;
        batch.__lodDeadSeq = typeof (city as any)?.__k7DeadDirtySeq === "number" ? ((city as any).__k7DeadDirtySeq >>> 0) : 0; batch.__lodDeadUntrackedVer = typeof (city as any)?.__k7DeadUntrackedVer === "number" ? ((city as any).__k7DeadUntrackedVer >>> 0) : 0;
        batch.__lodDeadSig = deadSig;
        if (deadIds !== undefined) batch.__lodDeadIds = deadIds;
      }
      const inc = packBatchMeshLodIncremental(
        city,
        key,
        batch,
        lod,
        mesh,
        needed,
        trisPerInst,
        slotRev,
        hiddenSlot,
        deadItems,
        deadSig,
        deadVer,
        lod.appendOnly === true,
      );
      if (inc) {
        if (freshMesh && slotsPreserved) {
          for (const attr of [mesh.instanceMatrix, mesh.instanceColor]) {
            if (!attr) continue;
            attr.clearUpdateRanges?.();
            attr.needsUpdate = true;
          }
        }
        return inc;
      }
    }
  }
  if (freshMesh) {
    batch.__lodBlockState = {};
    batch.__lodBlockSig = {};
  }
  const stateMap: Record<number, number> = batch.__lodBlockState || (batch.__lodBlockState = {});
  const blockSigMap: Record<number, { state: number; dropped: number; gen: number; deadMode: number; useList: boolean; serial: number; bh: number; visits: number }> = batch.__lodBlockSig || (batch.__lodBlockSig = {});
  const deadMode = deadItems ? 1 : 0;

  const zeroTier = (): number[] => new Array<number>(K7_HOST_TIER_COUNT).fill(0);
  let sig = 2166136261;
  sig = Math.imul(sig ^ slotRev, 16777619);
  let visits = 0;
  let hiddenBlockCount = 0;
  const states: number[] = [];
  for (let bi = 0; bi < blocks.length; bi += 1) {
    const block = blocks[bi];
    const arr = block?.__k7BatchItems?.[key] as Array<any> | undefined;
    if (!arr || arr.length === 0) continue;
    const id = block.__k7LodId as number;
    block.__k7PackedSeq = ((block.__k7PackedSeq as number | undefined) ?? 0) + 1;
    // 同上：块级字段，跨 type 时最后一次 pack 结果覆盖；仅分类指标
    block.__k7PackIncremental = false;
    let state = 0;
    if (lod.visibleOf(id)) {
      const tier = lod.tierOf(id);
      if (tier >= 0 && tier <= K7_HOST_MAX_TIER) state = 1 + tier;
    }
    states.push(state);
    sig = Math.imul(sig ^ id, 16777619);
    sig = Math.imul(sig ^ state, 16777619);
    if (state === 0) {
      hiddenBlockCount += 1;
      blockSigMap[id] = { state: 0, dropped: 0, gen: 0, deadMode, useList: false, serial: 0, bh: 0, visits: 0 };
      continue;
    }
    const tier = state - 1;
    const levelList = tier > 0 ? (block.__k7BatchLodItems?.[key]?.[tier] as Array<any> | undefined) : undefined;
    const useList = tier > 0 && Array.isArray(levelList);
    const dropped = tier > 0 ? (useList ? (block.__k7BatchLodDropped?.[key]?.[tier] ?? 0) : 0) : 0;
    if (tier > 0) sig = Math.imul(sig ^ dropped, 16777619);
    const gen = (block.__k7DeadGen ?? 0) as number;
    const serial = (block.__k7Serial ?? 0) as number;
    const cached = blockSigMap[id];
    if (
      cached &&
      cached.state === state &&
      cached.dropped === dropped &&
      cached.gen === gen &&
      cached.deadMode === deadMode &&
      cached.useList === useList &&
      cached.serial === serial
    ) {
      sig = Math.imul(sig ^ cached.bh, 16777619);
      continue;
    }
    const scan: any[] = useList ? levelList : arr;
    let bh = 2166136261;
    let blockVisits = 0;
    for (let k = 0; k < scan.length; k += 1) {
      const it = scan[k];
      const dead = deadItems ? deadItems.has(it) : false;
      const idIt = packItemIdOf(it);
      bh = Math.imul(bh ^ idIt, 16777619);
      bh = Math.imul(bh ^ (dead ? 1 : 0), 16777619);
      if (it.c !== undefined) bh = Math.imul(bh ^ 3, 16777619);
      if (tier > 0 && !useList) bh = Math.imul(bh ^ ((it.__k7LodLevel ?? 0) >= tier ? 7 : 11), 16777619);
      blockVisits += 1;
    }
    blockSigMap[id] = { state, dropped, gen, deadMode, useList, serial, bh, visits: blockVisits };
    visits += blockVisits;
    sig = Math.imul(sig ^ bh, 16777619);
  }
  const capNow = mesh.__capacity ?? mesh.instanceMatrix?.count ?? 0;
  const prevPacked = batch.__packedCount ?? 0;
  if (
    !freshMesh &&
    batch.__packSig === sig &&
    mesh.__capacity !== undefined &&
    mesh.count === Math.min(prevPacked, capNow) &&
    Array.isArray(batch.__visibleItems) &&
    batch.__lodLowDroppedByBlock &&
    Array.isArray(batch.__packedByTier) &&
    Array.isArray(batch.__trisByTier)
  ) {
    batch.__synced = needed;
    batch.__key = key;
    batch.__packRev = slotRev;
    batch.__lodDeadSig = deadSig;
    if (deadVer !== undefined) {
      batch.__lodDeadVer = deadVer;
      batch.__lodDeadSeq = typeof (city as any)?.__k7DeadDirtySeq === "number" ? ((city as any).__k7DeadDirtySeq >>> 0) : 0; batch.__lodDeadUntrackedVer = typeof (city as any)?.__k7DeadUntrackedVer === "number" ? ((city as any).__k7DeadUntrackedVer >>> 0) : 0;
      if (deadIds !== undefined) batch.__lodDeadIds = deadIds;
    }
    return {
      mesh,
      replaced: null,
      packed: prevPacked,
      hidden: needed - prevPacked,
      culled: hiddenBlockCount,
      lowDropped: batch.__lastLowDropped ?? 0,
      lowLeaks: batch.__lastLowLeaks ?? 0,
      visits,
      hiddenRedirects: 0,
      packedByTier: batch.__packedByTier ?? zeroTier(),
      trisByTier: batch.__trisByTier ?? zeroTier(),
      uploaded: false,
      incremental: false,
      changedSlots: 0,
      visitBound: 0,
    };
  }

  let w = 0;
  let lowDropped = 0;
  let lowLeaks = 0;
  let hiddenRedirects = 0;
  const packedByTier = zeroTier();
  const trisByTier = zeroTier();
  const orderIds = new Array<number>(needed);
  const visibleItems: any[] = [];
  const lowDroppedByBlock: Record<number, number> = {};
  const slumping = city?.fx?.rubble?.slumping as Map<any, { mat?: any }> | undefined;
  const slumpTmp = new Matrix4();
  const renderedAtSlot: any[] = [];
  let si = 0;
  const seenIds = new Set<number>();
  for (let bi = 0; bi < blocks.length; bi += 1) {
    const block = blocks[bi];
    const arr = block?.__k7BatchItems?.[key] as Array<any> | undefined;
    if (!arr || arr.length === 0) continue;
    const state = states[si];
    si += 1;
    const id = block.__k7LodId as number;
    seenIds.add(id);
    const prevState = stateMap[id];
    const prev = prevState === undefined ? -1 : prevState;
    if (state === 0) {
      if (prev !== 0) {
        for (let k = 0; k < arr.length; k += 1) {
          const it = arr[k];
          it.__k7Slot = hiddenSlot;
          it.b = batch;
          it.__k7Tier = -1;
          hiddenRedirects += 1;
          visits += 1;
        }
      }
      stateMap[id] = 0;
      lowDroppedByBlock[id] = 0;
      continue;
    }
    const tier = state - 1;
    const levelList = tier > 0 ? (block.__k7BatchLodItems?.[key]?.[tier] as Array<any> | undefined) : undefined;
    const useList = tier > 0 && Array.isArray(levelList);
    let blockLowDropped = 0;
    if (tier > 0) {
      blockLowDropped = block.__k7BatchLodDropped?.[key]?.[tier] ?? 0;
      lowDropped += blockLowDropped;
    }
    if (prev !== state) {
      for (let k = 0; k < arr.length; k += 1) {
        const it = arr[k];
        const keepNow = tier === 0 || (it.__k7LodLevel ?? 0) >= tier;
        if (keepNow) continue;
        it.__k7Slot = hiddenSlot;
        it.b = batch;
        it.__k7Tier = -1;
        hiddenRedirects += 1;
      }
    }
    const scan: any[] = useList ? levelList : arr;
    const sagMat = slumping?.get(block)?.mat;
    for (let k = 0; k < scan.length; k += 1) {
      const it = scan[k];
      const dead = deadItems ? deadItems.has(it) : false;
      const keep = tier === 0 || (it.__k7LodLevel ?? 0) >= tier;
      if (tier > 0 && !keep) {
        lowDropped += 1;
        blockLowDropped += 1;
      }
      if (dead || !keep) {
        it.__k7Slot = hiddenSlot;
        it.b = batch;
        it.__k7Tier = -1;
        continue;
      }
      mesh.setMatrixAt(w, sagMat?.elements ? (slumpTmp.multiplyMatrices(sagMat, it.m) as any) : it.m);
      if (it.c !== undefined) mesh.setColorAt(w, it.c);
      it.__k7Slot = w;
      it.b = batch;
      it.__k7Tier = tier;
      if (renderedAtSlot) renderedAtSlot[w] = it;
      visibleItems[w] = it;
      orderIds[w] = packItemIdOf(it);
      packedByTier[tier] += 1;
      trisByTier[tier] += trisPerInst;
      w += 1;
    }
    stateMap[id] = state;
    lowDroppedByBlock[id] = blockLowDropped;
  }
  for (const k in stateMap) {
    if (!seenIds.has(Number(k))) delete stateMap[k];
  }
  batch.__slotItems = visibleItems;
  if (isAtlas) {
    const slotItems = renderedAtSlot.map((it, idx) => ({ i: idx, rect: it?.rect }));
    const resolvedAtlas = resolveBatchGeometry(type, { type, items: slotItems } as any);
    if (resolvedAtlas.geometry !== batch.__geometry) {
      if (batch.__owned && batch.__geometry && batch.__geometry !== resolvedAtlas.geometry) {
        ownedGeometries.delete(batch.__geometry);
        batch.__geometry.dispose?.();
      }
      batch.__geometry = resolvedAtlas.geometry;
      batch.__owned = resolvedAtlas.owned;
      if (resolvedAtlas.owned) ownedGeometries.add(resolvedAtlas.geometry);
    }
    mesh.geometry = resolvedAtlas.geometry;
    batch.__atlasCount = needed;
  }
  mesh.setMatrixAt(Math.max(0, hiddenSlot), ZERO_PACK_MATRIX as any);
  batch.__filledCount = w;
  const capAfter = mesh.__capacity ?? mesh.instanceMatrix?.count ?? w;
  mesh.count = Math.min(w, capAfter);
  let rangeStart = 0;
  let rangeEnd = w;
  if (!freshMesh && Array.isArray(batch.__packedOrder)) {
    const prev = batch.__packedOrder as number[];
    const n = Math.max(prev.length, w);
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
  const uploaded = applyMergedUploadRanges(mesh, freshMesh, w, needed, rangeStart, rangeEnd, hiddenSlot);
  batch.__packSig = sig;
  batch.__packedOrder = orderIds;
  batch.__synced = needed;
  batch.__packRev = slotRev;
  batch.__packedCount = w;
  batch.__key = key;
  batch.__packedByTier = packedByTier;
  batch.__trisByTier = trisByTier;
  batch.__visibleItems = visibleItems;
  batch.__lodLowDroppedByBlock = lowDroppedByBlock;
  batch.__lodDeadSig = deadSig;
  batch.__lodDeadNeedSweep = false;
  batch.__lodDeadDirtyBlocks = null;
  batch.__lodDeadDirtyParts = null;
  if (deadVer !== undefined) {
    batch.__lodDeadVer = deadVer;
    batch.__lodDeadSeq = typeof (city as any)?.__k7DeadDirtySeq === "number" ? ((city as any).__k7DeadDirtySeq >>> 0) : 0; batch.__lodDeadUntrackedVer = typeof (city as any)?.__k7DeadUntrackedVer === "number" ? ((city as any).__k7DeadUntrackedVer >>> 0) : 0;
    if (deadIds !== undefined) batch.__lodDeadIds = deadIds;
  } else if (deadIds === undefined) {
    batch.__lodDeadIds = batchDeadIds(batch, deadItems);
  }
  batch.__lastLowDropped = lowDropped;
  batch.__lastLowLeaks = lowLeaks;
  return {
    mesh,
    replaced,
    packed: w,
    hidden: needed - w,
    culled: hiddenBlockCount,
    lowDropped,
    lowLeaks,
    visits,
    hiddenRedirects,
    packedByTier,
    trisByTier,
    uploaded,
    incremental: false,
    changedSlots: 0,
    visitBound: 0,
  };
}

/** 最简直接渲染：dead/低档过滤/视锥剔除 item 压紧写入 mesh 前导槽（mesh.count=可见实例数）。
 *  隐藏/过滤 item 指向每批末位 hiddenSlot（固定零矩阵），gen break() 不会误伤可见实例。
 *  新签名含 tier/可见/id/dead/color，变化才写矩阵/颜色并走 __packedOrder 范围上传。
 *  第 6 参 lod 缺省 = 旧行为（全部可见 tier0）。 */
export function packBatchMesh(
  city: any,
  group: { add: (mesh: any) => unknown },
  key: string,
  ownedGeometries: Set<unknown>,
  deadItems: Set<unknown> | null,
  lod?: K7PackLod | null,
): K7PackResult | null {
  const batch = city.batches?.[key];
  if (!batch) return null;
  batch.__k7Pack = true;
  if (!lod) return packBatchMeshLegacy(city, group, key, ownedGeometries, deadItems, batch);
  return packBatchMeshLod(city, group, key, ownedGeometries, deadItems, batch, lod);
}

const PACK_ITEM_IDS = new WeakMap<object, number>();
let PACK_ITEM_ID = 0;
export function packItemIdOf(it: object): number {
  let id = PACK_ITEM_IDS.get(it);
  if (id === undefined) {
    id = ++PACK_ITEM_ID;
    PACK_ITEM_IDS.set(it, id);
  }
  return id;
}
