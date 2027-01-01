/** shoeShape：调 vendor W1/rn 的薄封装 + MMD 采样回退（同字段）+ 脚骨/soleShape 校验纯函数。 */
import type { ShoeShapeLike, ShoeStateLike, SoleShapeLike } from "../types/arena";

export interface ShoeActorLike {
  soleShapes: unknown;
  printMode: string;
  fit: { scale: number; x: number; y: number; z: number };
  legs: Array<{ plantYaw: number }>;
}

export interface MmdShoeState extends ShoeStateLike {}

export function createShoeState(
  h: number,
  yaw: number,
  last: number,
  soleShapes: unknown,
  footPlantYaw: readonly [number, number],
): { g: MmdShoeState; actorLike: ShoeActorLike } {
  const g: MmdShoeState = {
    h,
    yaw,
    last,
    next: (last + 1) % 2,
    twist: 0,
    shoeAngles: [footPlantYaw[0] - Math.PI, footPlantYaw[1] - Math.PI],
    shoeShapes: soleShapes,
    printMode: "auto",
    shoeFit: { scale: 1, x: 0, y: 0, z: 0 },
    limitedHeight: false,
  };
  const actorLike: ShoeActorLike = {
    soleShapes,
    printMode: "auto",
    fit: g.shoeFit,
    legs: [{ plantYaw: footPlantYaw[0] }, { plantYaw: footPlantYaw[1] }],
  };
  return { g, actorLike };
}

/** 薄封装：调用 vendor W1 + rn，返回与 arena 原版同形的 shoeShape。 */
export function computeShoeShape(
  W1: (g: unknown, actor: unknown) => void,
  rn: (g: unknown, foot: number) => ShoeShapeLike | null,
  g: MmdShoeState,
  actorLike: ShoeActorLike,
  foot: number,
): ShoeShapeLike | null {
  W1(g, actorLike);
  return rn(g, foot);
}

export function isValidShoeShape(v: unknown): v is ShoeShapeLike {
  if (!v || typeof v !== "object") return false;
  const s = v as Partial<ShoeShapeLike>;
  return (
    typeof s.x === "number" &&
    typeof s.z === "number" &&
    typeof s.width === "number" &&
    typeof s.length === "number" &&
    typeof s.yaw === "number" &&
    Array.isArray(s.rows) &&
    s.width > 0 &&
    s.length > 0
  );
}

export function isValidSoleShapes(v: unknown): boolean {
  if (!Array.isArray(v) || v.length !== 2) return false;
  for (const item of v) {
    if (!item || typeof item !== "object") return false;
    const s = item as Partial<SoleShapeLike>;
    if (
      !(typeof s.width === "number" && s.width > 0) ||
      !(typeof s.length === "number" && s.length > 0) ||
      typeof s.right !== "number" ||
      typeof s.forward !== "number" ||
      typeof s.low !== "number" ||
      typeof s.yaw !== "number" ||
      !Array.isArray(s.rows)
    ) {
      return false;
    }
  }
  return true;
}

export interface SamplePoint {
  x: number;
  y: number;
  z: number;
}

/** 回退采样：由脚附近顶点构造与 vendor Bp 同字段的 soleShape（pressure=null）。 */
export function sampleSoleShapeFromPoints(
  points: readonly SamplePoint[],
  ankle: { x: number; y: number; z: number },
): SoleShapeLike | null {
  if (points.length < 3) return null;
  let minY = Number.POSITIVE_INFINITY;
  for (const p of points) if (p.y < minY) minY = p.y;
  if (!Number.isFinite(minY)) return null;
  const band = 0.035;
  const low: SamplePoint[] = [];
  for (const p of points) if (p.y <= minY + band) low.push(p);
  if (low.length < 3) return null;
  let meanX = 0;
  let meanZ = 0;
  for (const p of low) {
    meanX += p.x;
    meanZ += p.z;
  }
  meanX /= low.length;
  meanZ /= low.length;
  let cxx = 0;
  let cxz = 0;
  let czz = 0;
  for (const p of low) {
    const dx = p.x - meanX;
    const dz = p.z - meanZ;
    cxx += dx * dx;
    cxz += dx * dz;
    czz += dz * dz;
  }
  // PCA 主轴（脚掌长轴）：不依赖骨骼局部轴，保证 length 为较长边
  let angle = 0.5 * Math.atan2(2 * cxz, cxx - czz);
  const project = (a: number) => {
    const fx = Math.sin(a);
    const fz = Math.cos(a);
    const rx = Math.cos(a);
    const rz = -Math.sin(a);
    let minR = Number.POSITIVE_INFINITY;
    let maxR = Number.NEGATIVE_INFINITY;
    let minF = Number.POSITIVE_INFINITY;
    let maxF = Number.NEGATIVE_INFINITY;
    for (const p of low) {
      const dx = p.x - ankle.x;
      const dz = p.z - ankle.z;
      const r = dx * rx + dz * rz;
      const f = dx * fx + dz * fz;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (f < minF) minF = f;
      if (f > maxF) maxF = f;
    }
    return { fx, fz, rx, rz, minR, maxR, minF, maxF };
  };
  let proj = project(angle);
  if (proj.maxR - proj.minR > proj.maxF - proj.minF) {
    angle += Math.PI / 2;
    proj = project(angle);
  }
  let width = proj.maxR - proj.minR;
  let length = proj.maxF - proj.minF;
  if (!(width > 1e-4) || !(length > 1e-4)) return null;
  // 归一化到合理脚掌比例（length > width），符合 vendor Bp 范围
  width = Math.max(0.02, Math.min(0.1, width));
  length = Math.max(width * 1.45, Math.min(0.21, length));
  const right = (proj.minR + proj.maxR) / 2;
  const forward = (proj.minF + proj.maxF) / 2;
  const rowCount = 8;
  const rows: [number, number][] = [];
  const spanF = proj.maxF - proj.minF || 1;
  for (let row = 0; row < rowCount; row += 1) {
    const f0 = proj.minF + (row / rowCount) * spanF;
    const f1 = proj.minF + ((row + 1) / rowCount) * spanF;
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    for (const p of low) {
      const dx = p.x - ankle.x;
      const dz = p.z - ankle.z;
      const f = dx * proj.fx + dz * proj.fz;
      if (f < f0 || f > f1) continue;
      const r = dx * proj.rx + dz * proj.rz;
      if (r < lo) lo = r;
      if (r > hi) hi = r;
    }
    if (hi > lo) {
      rows.push([Math.max(-0.5, (lo - right) / width), Math.min(0.5, (hi - right) / width)]);
    } else {
      rows.push([0, 0]);
    }
  }
  if (!rows.some(([a, b]) => b > a)) {
    for (let i = 0; i < rowCount; i += 1) rows[i] = [-0.4, 0.4];
  }
  return {
    low: minY,
    right,
    forward,
    width,
    length,
    yaw: angle,
    rows,
    pressure: null,
  };
}

/** 脚骨匹配（MMD 标准骨骼名，全角/半角/罗马字备选）。 */
export const FOOT_BONE_NAMES: readonly string[][] = [
  ["左足首", "左脚首", "左足首_", "左足", "左つま先", "leftfoot", "left foot", "left ankle", "lefttoe", "left toe", "L足首"],
  ["右足首", "右脚首", "右足首_", "右足", "右つま先", "rightfoot", "right foot", "right ankle", "righttoe", "right toe", "R足首"],
];

export function matchFootBones<
  T extends { name?: string; world?: { x: number; y: number; z: number } },
>(bones: readonly T[]): [T, T] | null {
  const lowerNames = bones.map((b) => String(b.name ?? "").toLowerCase());
  const find = (candidates: readonly string[]): T | null => {
    for (const cand of candidates) {
      const idx = lowerNames.indexOf(cand.toLowerCase());
      if (idx >= 0) return bones[idx];
    }
    return null;
  };
  const left = find(FOOT_BONE_NAMES[0]);
  const right = find(FOOT_BONE_NAMES[1]);
  if (left && right) return [left, right];
  // Fallback picks lowest-y bone per left/right half using WORLD positions (Bone.position is parent-local).
  const positioned = bones.filter(
    (b) =>
      b.world &&
      Number.isFinite(b.world.x) &&
      Number.isFinite(b.world.y) &&
      Number.isFinite(b.world.z),
  );
  if (positioned.length < 2) return null;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  for (const b of positioned) {
    const x = b.world!.x;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  const midX = (minX + maxX) / 2;
  let l: T | null = null;
  let r: T | null = null;
  let lY = Number.POSITIVE_INFINITY;
  let rY = Number.POSITIVE_INFINITY;
  for (const b of positioned) {
    const x = b.world!.x;
    const y = b.world!.y;
    if (x < midX && y < lY) {
      l = b;
      lY = y;
    } else if (x > midX && y < rY) {
      r = b;
      rY = y;
    }
  }
  if (l && r && l !== r) return [l, r];
  return null;
}

/** 回退 shoeShape：与 vendor rn 同单位（身高归一化分数，不乘 h），stamp 内部再乘 h。 */
export function fallbackShoeShape(sole: SoleShapeLike, yaw: number): ShoeShapeLike {
  return {
    x: 0,
    z: 0,
    width: sole.width,
    length: sole.length,
    yaw,
    rows: sole.rows,
    pressure: sole.pressure ?? null,
  };
}

export function resolveShoeShape(
  w1Fn: Parameters<typeof computeShoeShape>[0],
  rnFn: Parameters<typeof computeShoeShape>[1],
  g: Parameters<typeof computeShoeShape>[2],
  actorLike: Parameters<typeof computeShoeShape>[3],
  foot: number,
  fallbackSole: SoleShapeLike,
  fallbackYaw: number,
): { shape: ShoeShapeLike; fellBack: boolean; error: string | null } {
  try {
    const shape = computeShoeShape(w1Fn, rnFn, g, actorLike, foot);
    if (isValidShoeShape(shape)) return { shape, fellBack: false, error: null };
    return {
      shape: fallbackShoeShape(fallbackSole, fallbackYaw),
      fellBack: true,
      error: "vendor-rn returned invalid shoeShape",
    };
  } catch (e) {
    return {
      shape: fallbackShoeShape(fallbackSole, fallbackYaw),
      fellBack: true,
      error: String((e as { message?: string })?.message ?? e),
    };
  }
}

export function fallbackSoleFromBox(halfW: number, halfL: number): SoleShapeLike {
  const width = Math.max(0.04, halfW * 2);
  const length = Math.max(0.12, halfL * 2);
  return {
    low: 0,
    right: 0,
    forward: length / 2,
    width,
    length,
    yaw: 0,
    rows: Array.from({ length: 8 }, () => [-0.4, 0.4] as [number, number]),
    pressure: null,
  };
}


