/**
 * Layout constants and tile rules aligned with the vendor building generator
 * (v311 冻结快照) and map layout tables (v3-demo layout.ts).
 */

export const TILE_SIZE = 3;
export const TILES_PER_SIDE = 6;
/** 6 x 6 tiles of 3m = 18m footprint. */
export const BLOCK_FOOTPRINT = TILE_SIZE * TILES_PER_SIDE;

/** Vendor `Ve = 3.6`. */
export const FLOOR_H = 3.6;
/** Slab top at `d * FLOOR_H + SLAB_TOP_OFFSET` (vendor `h = d * 3.6 + 0.16`). */
export const SLAB_TOP_OFFSET = 0.16;
export const SLAB_THICKNESS = 0.23;

export const FLOORS_MAX = 11;
export const FLOORS_MIN = 1;
export const STYLE_MIN = 0;
export const STYLE_MAX = 7;
export const VARIANT_MIN = 0;
export const VARIANT_MAX = 3;
/** UI/map parameter range for partition count (vendor P1 clamps 0..8). */
export const PARTITIONS_MIN = 0;
export const PARTITIONS_MAX = 4;
export const PARTITIONS_CLAMP_MAX = 8;

export const WALL_OFFSET = 8.86;
export const WALL_THICKNESS = 0.28;
export const WALL_INNER_OFFSET = 8.86;
export const LINTEL_HEIGHT = 0.69;
export const LINTEL_CENTER_Y = 3.025;
export const RAMP_X_OFFSET = -7.42;
export const RAMP_WIDTH = 2.43;
export const RAMP_DEPTH = 11.8;
export const RAMP_STEPS = 18;
export const RAMP_TREAD_DEPTH = RAMP_DEPTH / RAMP_STEPS;
export const RAMP_TREAD_RISE = 0.2;
export const RAMP_RAIL_ANGLE = Math.atan(3.6 / 11.8);
export const SIGN_Z_OFFSET = 9.15;
export const SIGN_SIZE = { w: 7, h: 0.8, d: 0.7 } as const;

export const CITY_GRID = 10;
export const TILE_WORLD = 32;
export const CITY_SPAN_TILES = CITY_GRID;
export const CITY_SPAN = (CITY_GRID * TILE_WORLD) / 2;
export const GRID_ORIGIN_BIAS = 464; // vendor ft: (v + 464) / 32, negative +30

export function slabTop(floor: number): number {
  return floor * FLOOR_H + SLAB_TOP_OFFSET;
}

/** Vendor `ft(v)`: grid coordinate used for style/variant/design derivation. */
export function coordToGrid(v: number): number {
  const e = (v + GRID_ORIGIN_BIAS) / TILE_WORLD;
  return e < 0 ? e + 30 : e;
}

/** Vendor `Oh(block, x, z)`: slab tile index 0..35 (column-major: x*6 + z). */
export function tileIndex(block: { x: number; z: number }, x: number, z: number): number {
  const col = Math.min(5, Math.max(0, Math.floor((x - block.x + 9) / 3)));
  const row = Math.min(5, Math.max(0, Math.floor((z - block.z + 9) / 3)));
  return col * 6 + row;
}

/** Vendor `Gh`: 36 tile adjacency lists (self, opposite, left, right, filtered). */
export const TILE_ADJACENCY: number[][] = Array.from({ length: 36 }, (_unused, e) =>
  [e - 6, e + 6, e % 6 ? e - 1 : -1, e % 6 < 5 ? e + 1 : -1].filter((t) => t >= 0 && t < 36),
);
