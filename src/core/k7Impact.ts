/** 原版 K7.impact 判定口径（冻结基线 21880-21914）+ glb 整栋建筑清单/密度/碰撞纯函数。 */
import { specOf, type DemoLevel } from "./levels";
import { BUILDING_IDS } from "./style.ts";
export { BUILDING_IDS } from "./style.ts";
import type { HugeAabb } from "./footstep";
import { LAYOUT_SEED } from "./layoutConstants.ts";

export interface ImpactInfo {
  kind: string;
  height: number;
  power?: number;
}

export interface PartBox {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  minY: number;
  maxY: number;
  minX?: number;
  maxX?: number;
  minZ?: number;
  maxZ?: number;
  dead?: boolean;
}

export interface ImpactParams {
  s: boolean;
  a: number;
  r: number;
  l: number;
}

export interface HitEval {
  hit: boolean;
  hitBy: "reach" | "ellipsoid" | null;
  r: number;
  l: number;
  p: number;
  m: number;
  g: number;
  params: ImpactParams;
}

export function impactParams(t: number, n: number, info?: ImpactInfo): ImpactParams {
  // branch-justification: 逐字对齐原版 K7.impact（冻结基线 21880-21888）的 kind 分支字面量；口径已冻结，无法配置化
  const s = !!info && info.kind !== "grind" && info.height > 0;
  const a = s ? Math.min(1, Math.max(0, info?.power || 0)) : 0;
  let r = 0;
  if (s && info) {
    // branch-justification: 逐字对齐原版 K7.impact（冻结基线 21880-21888）的 kind 分支字面量；口径已冻结，无法配置化
    if (info.kind === "jump") r = info.height * 1.08;
    // branch-justification: 逐字对齐原版 K7.impact（冻结基线 21880-21888）的 kind 分支字面量；口径已冻结，无法配置化
    else if (info.kind === "walk") r = info.height * 0.43;
    else r = info.height * (0.54 + 0.48 * a);
  }
  const l = s && info ? Math.min(t * 0.79, info.height * (0.075 + 0.118 * a)) : 0;
  // n 仅对齐原版 K7.impact(e,t,n,info) 签名（s/a/r/l 公式本身不使用 n；竖向半径由 impactHitTest 使用）
  void n;
  return { s, a, r, l };
}

export function impactHitTestDetailed(
  e: { x: number; y: number; z: number },
  t: number,
  n: number,
  info: ImpactInfo | undefined,
  f: PartBox,
  u: boolean = impactParams(t, n, info).s,
): HitEval {
  const params = impactParams(t, n, info);
  const { r, l } = params;
  const p = Math.max(0, Math.abs(f.x - e.x) - f.w * 0.5);
  const m = Math.max(0, Math.abs(f.z - e.z) - f.d * 0.5);
  const g = Math.max(0, Math.abs(f.y - e.y) - f.h * 0.5);
  if (f.dead || f.minY > e.y + (u ? Math.max(r, n) : n) || f.maxY < e.y - n) {
    return { hit: false, hitBy: null, r, l, p, m, g, params };
  }
  const reachHit = u && f.minY <= e.y + r && p * p + m * m <= l * l;
  const ellipsoidHit = (p * p + m * m) / (t * t) + (g * g) / (n * n) <= 1;
  if (reachHit) return { hit: true, hitBy: "reach", r, l, p, m, g, params };
  if (ellipsoidHit) return { hit: true, hitBy: "ellipsoid", r, l, p, m, g, params };
  return { hit: false, hitBy: null, r, l, p, m, g, params };
}

export function impactHitTest(
  e: { x: number; y: number; z: number },
  t: number,
  n: number,
  info: ImpactInfo | undefined,
  f: PartBox,
  u?: boolean,
): boolean {
  return impactHitTestDetailed(e, t, n, info, f, u).hit;
}

export function buildingPartBox(aabb: {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}): PartBox {
  const w = aabb.max.x - aabb.min.x;
  const d = aabb.max.z - aabb.min.z;
  const h = aabb.max.y - aabb.min.y;
  return {
    x: (aabb.min.x + aabb.max.x) / 2,
    y: (aabb.min.y + aabb.max.y) / 2,
    z: (aabb.min.z + aabb.max.z) / 2,
    w,
    d,
    h,
    minY: aabb.min.y,
    maxY: aabb.max.y,
    minX: aabb.min.x,
    maxX: aabb.max.x,
    minZ: aabb.min.z,
    maxZ: aabb.max.z,
    dead: false,
  };
}

export interface ChunkRef {
  cx: number;
  cz: number;
}

export function worldToChunk(level: DemoLevel, x: number, z: number): ChunkRef {
  const spec = specOf(level);
  const half = spec.worldSize / 2;
  const maxIndex = Math.ceil(spec.worldSize / spec.chunkSize) - 1;
  const cx = Math.max(0, Math.min(maxIndex, Math.floor((x + half) / spec.chunkSize)));
  const cz = Math.max(0, Math.min(maxIndex, Math.floor((z + half) / spec.chunkSize)));
  return { cx, cz };
}

export function chunkWorldRect(level: DemoLevel, cx: number, cz: number) {
  const spec = specOf(level);
  const half = spec.worldSize / 2;
  const minX = -half + cx * spec.chunkSize;
  const minZ = -half + cz * spec.chunkSize;
  return { minX, minZ, maxX: minX + spec.chunkSize, maxZ: minZ + spec.chunkSize };
}

export function activeChunkRefs(level: DemoLevel, focus: ChunkRef): ChunkRef[] {
  const spec = specOf(level);
  const maxIndex = Math.ceil(spec.worldSize / spec.chunkSize) - 1;
  const out: ChunkRef[] = [];
  for (let dz = -spec.chunkRadius; dz <= spec.chunkRadius; dz += 1) {
    const cz = focus.cz + dz;
    if (cz < 0 || cz > maxIndex) continue;
    for (let dx = -spec.chunkRadius; dx <= spec.chunkRadius; dx += 1) {
      const cx = focus.cx + dx;
      if (cx < 0 || cx > maxIndex) continue;
      out.push({ cx, cz });
    }
  }
  return out;
}

export interface ProcDecorPlan {
  roads: Array<{ x: number; z: number; resourceId: number }>;
  trees: Array<{ x: number; z: number; resourceId: number }>;
  props: Array<{ x: number; z: number }>;
}

let decorPlanCache: { seed: number; plan: ProcDecorPlan } | null = null;

/** arch v2 A：无树/道具/路/tile 装饰数据（旧 map decor 在 C/E 轮删除）。 */
export function planProcDecor(seed: number = LAYOUT_SEED): ProcDecorPlan {
  if (decorPlanCache && decorPlanCache.seed === seed) return decorPlanCache.plan;
  const plan: ProcDecorPlan = { roads: [], trees: [], props: [] };
  decorPlanCache = { seed, plan };
  return plan;
}

export interface Box3Like {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

export interface GlbInstance {
  key: string;
  id: string;
  cx: number;
  cz: number;
  x: number;
  z: number;
  aabb: Box3Like;
}

export interface GlbCollisionHit {
  key: string;
  id: string;
  hitBy: "reach" | "ellipsoid";
  partBox: PartBox;
  r: number;
  l: number;
  p: number;
  m: number;
  g: number;
}

export interface GlbCollisionInput {
  instances: readonly GlbInstance[];
  destroyed: ReadonlySet<string>;
  hugeAabb: HugeAabb;
  e: { x: number; y: number; z: number };
  t: number;
  n: number;
  info: ImpactInfo;
}

/** L2/L3 碰撞：宽相位仅按平面范围筛候选，命中唯一由 impactHitTest 决定。 */
export function checkGlbCollision(input: GlbCollisionInput): GlbCollisionHit[] {
  const hits: GlbCollisionHit[] = [];
  const t = input.t;
  const n = input.n;
  const u = impactParams(t, n, input.info).s;
  const pad = t + 0.5;
  const expandMinX = input.e.x - pad;
  const expandMaxX = input.e.x + pad;
  const expandMinZ = input.e.z - pad;
  const expandMaxZ = input.e.z + pad;
  const hugeMinX = input.hugeAabb.min.x;
  const hugeMaxX = input.hugeAabb.max.x;
  const hugeMinZ = input.hugeAabb.min.z;
  const hugeMaxZ = input.hugeAabb.max.z;
  for (const inst of input.instances) {
    if (input.destroyed.has(inst.key)) continue;
    if (inst.aabb.max.x < Math.min(expandMinX, hugeMinX)) continue;
    if (inst.aabb.min.x > Math.max(expandMaxX, hugeMaxX)) continue;
    if (inst.aabb.max.z < Math.min(expandMinZ, hugeMinZ)) continue;
    if (inst.aabb.min.z > Math.max(expandMaxZ, hugeMaxZ)) continue;
    const partBox = buildingPartBox(inst.aabb);
    const ev = impactHitTestDetailed(input.e, t, n, input.info, partBox, u);
    if (!ev.hit || !ev.hitBy) continue;
    hits.push({
      key: inst.key,
      id: inst.id,
      hitBy: ev.hitBy,
      partBox,
      r: ev.r,
      l: ev.l,
      p: ev.p,
      m: ev.m,
      g: ev.g,
    });
  }
  return hits;
}
