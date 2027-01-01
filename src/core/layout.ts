/** 哈希 + 建筑风格参数表（照 arena-port params.ts）+ K7/K7TileHost 规格类型（v2 两级；无 window/mapPlan 布局）。 */

import {
  FULL_GRID_ORIGIN,
  GLOBAL_CELL,
  GLOBAL_CELLS,
  GLOBAL_COLS,
  GLOBAL_HALF,
  GLOBAL_ROWS,
  LAYOUT_SEED,
  globalCellOf,
} from "./layoutConstants.ts";
import { pickWholeBuildingForStyle, styleMix32, type District } from "./style.ts";

export { DISTRICTS, type District } from "./style.ts";

export {
  FULL_GRID_ORIGIN,
  GLOBAL_CELL,
  GLOBAL_CELLS,
  GLOBAL_COLS,
  GLOBAL_HALF,
  GLOBAL_ROWS,
  LAYOUT_SEED,
  globalCellOf,
};

/** 32 位整数混合（同 map-levels hash.ts 同实现）。 */
export function mix32(...parts: number[]): number {
  let h = 0x9e3779b9;
  for (const part of parts) {
    h ^= (part | 0) + 0x9e3779b9 + (h << 6) + (h >>> 2);
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
  }
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DISTRICT_LABELS: Record<District, string> = {
  bay: "海湾街区",
  sakura: "樱川",
  neon: "霓虹",
};

export const STYLE_MIN = 0;
export const STYLE_MAX = 7;
export const VARIANT_MIN = 0;
export const VARIANT_MAX = 3;
export const PARTITIONS_MIN = 0;
export const PARTITIONS_MAX = 4;
export const FLOORS_MAX = 11;

export const JF: string[] = [
  "hHhpsHcopA",
  "hTgsHpaAoa",
  "hsgSacWpmO",
  "HhHokDqEwa",
  "ahpMbRdOqA",
  "HahckmwKpo",
  "haApdcrEoa",
  "hpHoqMkAph",
  "ahchOpwaAH",
  "HhpaHahphH",
];

export const E7: Record<string, number> = {
  h: 2,
  H: 3,
  a: 4,
  A: 6,
  c: 1,
  o: 6,
  O: 8,
  s: 2,
  S: 3,
  T: 6,
  g: 0,
  p: 0,
};

export const P4: Record<string, number> = {
  b: 10,
  r: 5,
  R: 7,
  k: 5,
  K: 7,
  d: 4,
  D: 7,
  m: 3,
  M: 8,
  q: 6,
  w: 5,
  W: 9,
  E: 8,
};

const FLOORS_BY_KIND: Record<string, number> = { ...E7, ...P4 };

export const LF: string[] = [
  "BR0MEFBE0M",
  "FET0BMREFB",
  "MBERFTBFMR",
  "0FBRME0RBE",
  "P0HCDARE0F",
  "ACOV0CBMFB",
  "VHA0V0FRET",
  "0ACVHPB0MF",
  "CP0OACMEB0",
  "AHV0VP0RFB",
];

export const RF: Record<string, number> = {
  "0": 0,
  D: 5,
  H: 8,
  V: 2,
  A: 3,
  C: 4,
  O: 6,
  P: 3,
  M: 10,
  R: 8,
  B: 6,
  F: 4,
  E: 9,
  T: 11,
};

export const BRAND: Record<string, number> = {
  D: 3,
  H: 1,
  V: 2,
  A: 6,
  C: 10,
  O: 0,
  P: 7,
  M: 9,
  B: 11,
  R: 3,
  T: 5,
  E: 8,
  F: 9,
};

export const KINDS: string[] = (() => {
  const seen: string[] = [];
  for (const row of JF) for (const ch of row) if (!seen.includes(ch)) seen.push(ch);
  return seen;
})();

export const NEON_KINDS: string[] = (() => {
  const seen: string[] = [];
  for (const row of LF) for (const ch of row) if (!seen.includes(ch)) seen.push(ch);
  return seen;
})();

export function kindsForDistrict(district: District): string[] {
  return district === "neon" ? NEON_KINDS : KINDS;
}

export function kindFloorsMax(kind: string, district: District): number {
  if (district === "neon") return RF[kind] ?? 0;
  return FLOORS_BY_KIND[kind] ?? FLOORS_MAX;
}

export function isTraditionalKind(kind: string): boolean {
  const lower = kind.toLowerCase();
  return lower === "t" || lower === "s";
}

export function isRetailKind(kind: string): boolean {
  return !!P4[kind];
}

export function legalKindsForDistrict(district: District): string[] {
  return kindsForDistrict(district).filter((k) => kindFloorsMax(k, district) > 0);
}

export interface BlockSpec {
  col: number;
  row: number;
  x: number;
  z: number;
  district: District;
  kind: string;
  floors: number;
  style: number;
  variant: number;
  design: number;
  designHigh: boolean;
  partitions: number;
  furniture: number;
  retail: boolean;
  traditional: boolean;
  park: boolean;
  lot: "building" | "park";
  buildingId?: string;
  big?: boolean;
  chunkKey?: string;
  failed: number;
  lost: number;
  channel?: number;
  back?: boolean;
  brand?: number;
  address?: number;
}

export interface WindowBlock extends BlockSpec {
  localO: number;
  localS: number;
  localX: number;
  localZ: number;
}

export interface NeonBlockFields {
  channel: number;
  back: boolean;
  brand: number;
  address: number;
}

/** 建筑稳定字段构造（固定 salt 表，防两处手写漂移）。 */
export function neonBlockFieldsOf(col: number, row: number, x: number, z: number): NeonBlockFields {
  const c10 = ((col % 10) + 10) % 10;
  const r10 = ((row % 10) + 10) % 10;
  const ch = LF[r10][c10];
  return {
    channel: (col * 7 + row * 11 + col * row * 3) % 6,
    back: Math.max(x, -z) > 32,
    brand: BRAND[ch] ?? 0,
    address: col * 19 + row * 41 + col * row * 5,
  };
}

export interface BuildingStyleFields {
  kind: string;
  floors: number;
  style: number;
  variant: number;
  design: number;
  designHigh: boolean;
  partitions: number;
  furniture: number;
  retail: boolean;
  traditional: boolean;
  yaw: number;
  modelId: string;
}

/** 风格字段唯一派生（gridCity.buildingGridSpecAt 唯一消费）。 */
export function buildingStyleFieldsOf(
  seed: number,
  col: number,
  row: number,
  district: District,
): BuildingStyleFields {
  const u = (salt: number) => (styleMix32(seed, salt, col, row) >>> 8) / 0x1000000;
  const legal = legalKindsForDistrict(district);
  const kind = legal[Math.floor(u(0x4b49) * legal.length) % legal.length];
  const maxFloors = kindFloorsMax(kind, district);
  const floors = 1 + Math.floor(u(0x464c) * maxFloors);
  const style = Math.floor(u(0x5354) * 8);
  const variant = Math.floor(u(0x5641) * 4);
  const partitions = Math.floor(u(0x5041) * 5);
  const furniture = [0, 0.5, 1][Math.floor(u(0x4655) * 3)];
  const designHigh = u(0x4448) < 0.5;
  const design = style + (designHigh ? 8 : 0);
  const retail = district !== "neon" && isRetailKind(kind);
  const traditional = district !== "neon" && isTraditionalKind(kind);
  const yaw = Math.floor(u(0x5941) * 4) * (Math.PI / 2);
  const key = `b:${col},${row}`;
  const modelId = pickWholeBuildingForStyle(seed, key, "", district).buildingId;
  return {
    kind,
    floors,
    style,
    variant,
    design,
    designHigh,
    partitions,
    furniture,
    retail,
    traditional,
    yaw,
    modelId,
  };
}
