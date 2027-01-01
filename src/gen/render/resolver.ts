/**
 * Batch type -> geometry resolver (Phase 3b, rewrite of vendor `k7Build.resolveBatchGeometry`
 * against the self-hosted gen geometry tables).
 *
 * Resolution order mirrors vendor / Phase 2b preview:
 *   n7/$g (baked roof e5) -> Gf/neonGeometryOf -> S7/jpGeometryByName -> R7/jpGeometryOf
 *   -> propGeometryOf (12 n5 props) -> base leaf/pole/arch/pane -> box fallback.
 *
 * Source: demos/v3-1-1-demo/src/render/k7Build.ts (identity/ownership split) and
 * src/gen/preview.ts (Phase 2b preview resolver).
 */
// branch-justification: ①几何类型名（leaf/pole/arch/pane、nc*/jp*、12 prop 名）是冻结 oracle
//   batch.type 字面量，必须按名分派；②改成配置表会把 resolver 与 GEN/GEOM 判据拆成两套，
//   且无表达力增量。
import type { BufferGeometry, Material } from "three";
import { $g } from "../geom/roof";
import { neonGeometryOf } from "../geom/neon";
import { jpGeometryByName, jpGeometryOf } from "../geom/jp";
import { propGeometryOf } from "../building/props";
import {
  createArchGeometry,
  createBoxGeometry,
  createCylinderGeometry,
  createLeafGeometry,
  createPlaneGeometry,
} from "../geom/base";
import type { Batch, Item } from "../types";

export interface GeometryResolution {
  geometry: BufferGeometry;
  owned: boolean;
}

export interface BatchGeometryInput {
  type: string;
  items: readonly (Item | { i: number; rect?: [number, number, number, number] })[];
}

/** Atlas-rect clones owned by the caller (must be disposed with the mesh). */
export const OWNED_GF_TYPES: ReadonlySet<string> = new Set(["ncAd", "ncPrint", "ncTall"]);
export const OWNED_R7_TYPES: ReadonlySet<string> = new Set([
  "jpRibbon",
  "jpLogo",
  "jpType",
  "jpScreen",
  "jpBanner",
]);
export const ATLAS_TYPES: ReadonlySet<string> = new Set([
  ...OWNED_GF_TYPES,
  ...OWNED_R7_TYPES,
]);

/** D6: jp atlas types have no vendor material (tokyo-*.webp stripped); fallback flat sign color. */
export const JP_ATLAS_FALLBACK_TYPES: ReadonlySet<string> = new Set([
  "jpType",
  "jpBanner",
  "jpScreen",
  "jpRibbon",
  "jpLogo",
]);

const baseCache = new Map<string, BufferGeometry>();

function baseGeometryOf(type: string): BufferGeometry | undefined {
  // branch-justification: ①四类基础几何键 leaf/pole/arch/pane 是 vendor `F7/H7/q7/W7/$7`
  //   的冻结映射（k7Build.GEOMETRY_BY_TYPE 同键）；②配置化会与 preview/2b 映射分叉。
  let geometry: BufferGeometry | undefined;
  if (type === "leaf") geometry = createLeafGeometry();
  else if (type === "pole") geometry = createCylinderGeometry();
  else if (type === "arch") geometry = createArchGeometry();
  else if (type === "pane") geometry = createPlaneGeometry();
  if (!geometry) return undefined;
  baseCache.set(type, geometry);
  return geometry;
}

let boxGeometry: BufferGeometry | undefined;

/** Shared unit box fallback (`F7` = BoxGeometry(1,1,1)). */
export function getBoxGeometry(): BufferGeometry {
  if (!boxGeometry) boxGeometry = createBoxGeometry();
  return boxGeometry;
}

/**
 * Resolve a batch's geometry. When `batch` is omitted (or for non-atlas types) atlas types
 * fall back to their base geometry with an empty atlasRect (only useful for tests/probing).
 */
export function resolveBatchGeometry(
  type: string,
  batch?: BatchGeometryInput | Batch | null,
): GeometryResolution {
  const roof = $g(type);
  if (roof) return { geometry: roof, owned: false };

  const input: BatchGeometryInput | undefined = batch
    ? { type, items: (batch as BatchGeometryInput).items ?? [] }
    : undefined;
  const neon = neonGeometryOf(input ?? { type, items: [] });
  if (neon) return { geometry: neon, owned: OWNED_GF_TYPES.has(type) };

  const jpName = jpGeometryByName(type);
  if (jpName) return { geometry: jpName, owned: false };

  const jp = jpGeometryOf(input ?? { type, items: [] });
  if (jp) return { geometry: jp, owned: OWNED_R7_TYPES.has(type) };

  const prop = propGeometryOf(type);
  if (prop) return { geometry: prop, owned: false };

  let base = baseCache.get(type);
  if (!base) {
    const created = baseGeometryOf(type);
    if (created) base = created;
  }
  if (base) return { geometry: base, owned: false };

  return { geometry: getBoxGeometry(), owned: false };
}

/** Convenience facade for callers that only need the geometry. */
export function geometryOf(
  type: string,
  batch?: BatchGeometryInput | Batch | null,
): BufferGeometry {
  return resolveBatchGeometry(type, batch).geometry;
}

/** Resolve the material for a batch type; missing jp atlas types use the flat fallback. */
export function resolveBatchMaterial(
  mats: Record<string, Material | undefined>,
  type: string,
  jpAtlasFallback?: Material,
): Material | undefined {
  const material = mats[type];
  if (material) return material;
  if (JP_ATLAS_FALLBACK_TYPES.has(type)) return jpAtlasFallback;
  return undefined;
}
