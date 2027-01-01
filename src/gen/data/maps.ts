/**
 * Map-side district tables (copied from demos/v3-1-1-demo/src/core/layout.ts /
 * the original demo/src/arena-tables.ts, which mirror the vendor map tables).
 * The vendor split itself does not contain map tables (lb.init was removed in S2).
 */
import { FLOORS_MAX } from "../layout";
import type { District } from "../types";

export const DISTRICTS: readonly District[] = ["bay", "sakura", "neon"];

/** 10x10 bay/sakura kind grid. */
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

/** Bay/sakura kind -> floors. */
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

/** Retail kind -> floors (overrides E7 via FLOORS_BY_KIND). */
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

/** Neon 10x10 kind grid. */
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

/** Neon kind -> floors. */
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

/** Neon kind -> brand index (into vendor w1/Pa tables). */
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

export interface NeonBlockFields {
  channel: number;
  back: boolean;
  brand: number;
  address: number;
}

/** Deterministic neon block fields (vendor map side, not in split). */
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
