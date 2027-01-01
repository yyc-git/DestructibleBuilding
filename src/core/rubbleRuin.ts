/** 废墟统一表示纯生成器（TASK 方案 A）：确定性散块布局 + mound 生成，供 RubbleLayer 与测试复用。 */
import { Color, Float32BufferAttribute, PlaneGeometry } from "three";
import { moundHeight, smoothstep } from "../gen/destroy/city";
import { FLOOR_HEIGHT } from "./k7Destroy";

export type LedgerRubbleEntry = {
  deadParts?: string[];
  pendingFloors?: number[];
  partDamage?: Record<string, number>;
  failed?: number;
  lost?: number;
  collapsed?: boolean;
  hp?: number;
};

export const RUBBLE_KIND_BY_PART: Record<string, string> = {
  wall: "brick",
  slab: "chip",
  roof: "chip",
  lintel: "beam",
  sign: "beam",
  glass: "glass",
  window: "glass",
};
export const RUBBLE_COLOR_BY_KIND: Record<string, number> = {
  glass: 0xa9c4d8,
  chip: 0x9c9488,
  beam: 0x7f6a55,
  metal: 0x8a9099,
  brick2: 0xa5614a,
};
export const ODD_BRICK_KIND: Record<string, string> = { brick: "brick2" };

export function hashString32(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function rubbleKindOfPart(kind: string): string {
  return RUBBLE_KIND_BY_PART[kind] ?? "chip";
}

export function rubbleEntrySig(entry: LedgerRubbleEntry): string {
  const dead = entry.deadParts?.length ?? 0;
  const pending = entry.pendingFloors?.length ?? 0;
  const damage = entry.partDamage ? Object.keys(entry.partDamage).length : 0;
  if (dead === 0 && pending === 0 && damage === 0 && entry.collapsed !== true && (entry.lost ?? 0) === 0) return "";
  return `${dead}|${pending}|${damage}|${typeof entry.failed === "number" ? entry.failed : "n"}|${entry.lost ?? 0}|${entry.collapsed ? 1 : 0}`;
}

export function rubblePieceCount(entry: LedgerRubbleEntry): number {
  const dead = entry.deadParts?.length ?? 0;
  const damage = entry.partDamage ? Object.keys(entry.partDamage).length : 0;
  const pending = entry.pendingFloors?.length ?? 0;
  const collapsed = entry.collapsed === true;
  if (collapsed) return 30;
  let n = Math.min(240, Math.max(dead, damage) * 3);
  n += Math.min(48, pending * 4);
  if (n === 0) n = 6;
  return Math.min(288, n);
}

// branch-justification: ①与 Rubble.collapse 的 kh(block) 同表（vendor tf 的首列比较 <5）；②style 0..7 为固定风格枚举，表索引替代字面量分支。
const RING_KH = [false, false, true, true, false, false, true, false];
// branch-justification: ①cm = [slabHero, brickHero, concreteHero] 是 Rubble.collapse 的环形堆块轮转顺序；②固定表替代分支。
const RING_KINDS = ["slabHero", "brickHero", "concreteHero"];

export interface RuinSpecLike {
  x: number;
  z: number;
  localX: number;
  localZ: number;
  floors: number;
  style: number;
  rubbleScale?: number;
  district?: string;
}

export interface RuinBlockLike {
  x: number;
  z: number;
  floors: number;
  style: number;
  failed: number;
  rubbleScale: number;
}

export interface RuinPieceDescriptor {
  kind: string;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  color: [number, number, number];
}

export interface RuinDescriptor {
  key: string;
  sig: string;
  x: number;
  z: number;
  floors: number;
  district: string;
  block: RuinBlockLike;
  spec: RuinSpecLike;
  pieces: RuinPieceDescriptor[];
}

const PI = Math.PI;

function hi(i: number, e: number): number {
  const t = Math.sin(i * 34.2719 + e * 17.618) * 43758.5453;
  return t - Math.floor(t);
}

function ringKindsKh(style: number): boolean {
  const idx = Math.max(0, Math.min(RING_KH.length - 1, style));
  return RING_KH[idx];
}

export function buildRuinDescriptor(
  key: string,
  entry: LedgerRubbleEntry,
  spec: RuinSpecLike,
  thickness: Record<string, number> = {},
): RuinDescriptor | null {
  const sig = rubbleEntrySig({ ...entry, collapsed: true });
  if (!sig) return null;
  const s = spec.rubbleScale ?? 1;
  const floors = Math.max(1, spec.floors || 1);
  const block: RuinBlockLike = {
    x: spec.localX,
    z: spec.localZ,
    floors,
    style: spec.style,
    failed: 0,
    rubbleScale: s,
  };
  const blockArg = block as unknown as Parameters<typeof moundHeight>[0];
  const pieces: RuinPieceDescriptor[] = [];
  const deadKinds = (entry.deadParts ?? [])
    .map((partKey) => {
      const idx = partKey.lastIndexOf(":");
      return idx >= 0 ? partKey.slice(idx + 1) : partKey;
    })
    .filter((k) => k.length > 0);
  const total = rubblePieceCount({ ...entry, collapsed: true });
  const collapsed = entry.collapsed === true;
  for (let i = 0; i < total; i += 1) {
    const h = hashString32(`${key}|${sig}|${i}`);
    const r1 = (h & 0xffff) / 0xffff;
    const r2 = ((h >>> 8) & 0xffff) / 0xffff;
    const r3 = ((h >>> 16) & 0xffff) / 0xffff;
    const r4 = (Math.imul(h, 2654435761) >>> 0) / 0xffffffff;
    const partKind =
      deadKinds.length > 0 ? deadKinds[i % deadKinds.length] : collapsed ? (i % 3 === 0 ? "slab" : "wall") : "wall";
    let kind = rubbleKindOfPart(partKind);
    if ((i & 1) === 1) kind = ODD_BRICK_KIND[kind] ?? kind;
    const dx = (r1 * 2 - 1) * 8.6;
    const dz = (r2 * 2 - 1) * 8.6;
    const scale = 0.32 + r4 * 0.55;
    const sy = scale * 0.75;
    const sz = scale * 0.9;
    const lift = Math.max(0.027, sy * (thickness[kind] ?? 0.2));
    const lx = spec.localX + dx;
    const lz = spec.localZ + dz;
    const y = moundHeight(blockArg, lx, lz) + lift * 0.83 + 0.02;
    const color = new Color(RUBBLE_COLOR_BY_KIND[kind] ?? 0xb26b4f);
    pieces.push({
      kind,
      x: spec.x + dx,
      y,
      z: spec.z + dz,
      rx: (r1 * 2 - 1) * 0.9,
      ry: r2 * PI * 2,
      rz: (r3 * 2 - 1) * 0.9,
      sx: scale,
      sy,
      sz,
      color: [color.r, color.g, color.b],
    });
  }
  const ringCount = Math.ceil(18 * s);
  const ringColor = new Color(1, 0.96, 0.89);
  const kh = ringKindsKh(block.style);
  for (let c = 0; c < ringCount; c += 1) {
    const d = hi(c + 14, spec.localX) * PI * 2;
    const h = Math.sqrt(hi(c + 2, spec.localZ)) * 8.3 * s;
    const lx = spec.localX + Math.cos(d) * h;
    const lz = spec.localZ + Math.sin(d) * h;
    const p = (1.8 + 2.8 * hi(lx, lz)) * Math.sqrt(s);
    const m = c < 3 ? "pile" : c % 3 === 1 && !kh ? "concreteHero" : RING_KINDS[c % 3];
    const g = moundHeight(blockArg, lx, lz) + p * (m === "pile" ? 0.07 : 0.023);
    pieces.push({
      kind: m,
      x: spec.x + Math.cos(d) * h,
      y: g,
      z: spec.z + Math.sin(d) * h,
      rx: (hi(c + 3, spec.localX) - 0.5) * 0.7,
      ry: d,
      rz: (hi(c + 5, spec.localZ) - 0.5) * 0.78,
      sx: p,
      sy: p * 0.92,
      sz: p * 0.89,
      color: [ringColor.r, ringColor.g, ringColor.b],
    });
  }
  return {
    key,
    sig,
    x: spec.x,
    z: spec.z,
    floors,
    district: spec.district ?? "bay",
    block,
    spec,
    pieces,
  };
}

export function buildRuinMoundGeometry(spec: RuinSpecLike, segments: number): PlaneGeometry {
  const s = spec.rubbleScale ?? 1;
  const half = 10.7 * s;
  const n = new PlaneGeometry(21.4 * s, 21.4 * s, segments, segments);
  n.rotateX(-PI / 2);
  const o = n.attributes.position;
  const a: number[] = [];
  const phase = hi(spec.localX ?? 0, spec.localZ ?? 0) * Math.PI * 2;
  const block = {
    x: spec.localX,
    z: spec.localZ,
    floors: spec.floors,
    style: spec.style,
    failed: 0,
    rubbleScale: s,
  } as unknown as Parameters<typeof moundHeight>[0];
  for (let c = 0; c < o.count; c += 1) {
    let d = o.getX(c);
    let h = o.getZ(c);
    const r = Math.hypot(d, h);
    const theta = Math.atan2(h, d);
    const edgeNoise = 0.74 + 0.16 * Math.sin(3 * theta + phase) + 0.1 * Math.sin(5 * theta + phase * 2.1) + 0.06 * Math.sin(8 * theta + phase * 1.3);
    const R = half * Math.max(0.55, Math.min(1, edgeNoise));
    const shrink = r > 1e-6 ? Math.min(1, R / r) : 1;
    d *= shrink;
    h *= shrink;
    const f = hi(d + spec.localX, h + spec.localZ);
    const u = moundHeight(block, d + spec.localX, h + spec.localZ);
    const rn = Math.min(1, r / Math.max(1e-6, R));
    const edge = 1 - smoothstep(rn, 0.5, 1.0);
    const peaks = 0.66 + 0.22 * Math.sin(4 * theta + phase * 1.7) + 0.12 * Math.sin(7 * theta + phase * 2.3);
    const breakup = (f - 0.5) * 0.32 * smoothstep(rn, 0.05, 0.45);
    const y = Math.max(0, (u * peaks + breakup) * edge - 0.02 * edge);
    o.setXYZ(c, d, y, h);
    const p = 0.47 + f * 0.49;
    a.push(p * 0.99, p * 0.96, p * 0.93);
  }
  n.setAttribute("color", new Float32BufferAttribute(a, 3));
  n.computeVertexNormals();
  return n;
}

export function ruindPieceCountOf(descriptor: RuinDescriptor): number {
  return descriptor.pieces.length;
}
