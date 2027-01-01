import type { Box3, Color, Matrix4 } from "three";

export type District = "bay" | "sakura" | "neon";

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface ArenaParams {
  partitions?: number;
  furniture?: number;
  style?: number;
  variant?: number;
  design?: number;
}

export interface Item {
  b: Batch;
  i: number;
  m: Matrix4;
  c: Color;
  rect?: [number, number, number, number];
  /** Lazy vendor `rb` cache fields (set by break/reset for packed batches). */
  matrix?: Matrix4 | null;
  color?: Color | null;
}

export interface Batch {
  items: Item[];
  type: string;
  local: boolean;
  /** Vendor InstancedMesh (or oracle stub; may be absent in pure-data tests). */
  mesh?: any;
  /** Vendor packed-batch flag (city.large); false in the standard demo path. */
  packed?: boolean;
}

export interface Part {
  b: Block | null;
  f: number;
  kind: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  solid: boolean;
  items: Item[];
  dead: boolean;
  skip?: boolean;
  box: Box3;
  id: number;
  tile?: number;
  floorCollapse?: boolean;
  curve?: { x: number; z: number; r: number };
  /** Vendor break(part, fell) flag. */
  fell?: boolean;
  /** Vendor chain links (recursively broken with fell=true). */
  links?: Part[];
  /** Optional tide part reference (vendor tide.destroy path). */
  tide?: unknown;
  /** Vendor part.parent fallback used by trace(). */
  parent?: Part;
}

/** Result of part(...) when P2a skips the part (not pushed into parts/layers, no id). */
export interface SkippedPart {
  b: Block | null;
  f: number;
  kind: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  solid: boolean;
  items: Item[];
  dead: true;
  skip: true;
  box: Box3;
  curve?: { x: number; z: number; r: number };
}

export interface Block {
  x: number;
  z: number;
  floors: number;
  kind?: string;
  retail?: boolean;
  traditional?: boolean;
  style?: number;
  variant?: number;
  design?: number;
  outer?: boolean;
  park?: boolean;
  parts: Part[];
  layers: Part[][];
  tiles?: (Part | null)[][];
  facades?: Part[][];
  lamps?: unknown[];
  shell?: number;
  roofRise?: number;
  failed?: number;
  lost?: number;
  channel?: number;
  back?: boolean;
  brand?: number;
  address?: number;
  __worldStyle?: number;
  __worldVariant?: number;
  __worldDesign?: number;
  /** Vendor destruction fields. */
  resort?: boolean;
  rubbleScale?: number;
  tide?: unknown;
}

/** The subset of city state consumed by add()/part(). */
export interface PartContext {
  parts: Part[];
  batches: Record<string, Batch>;
  span: number;
  large?: boolean;
}
