/** arch v2：世界坐标与尺度常量唯一来源（§1.1；engine-free）。 */
export const WORLD_SIZE = 98304;
export const WORLD_HALF = WORLD_SIZE / 2;
export const WORLD_CELL = 32;
export const WORLD_CELLS_PER_SIDE = WORLD_SIZE / WORLD_CELL;
export const PROC_TILE = 1024;
export const PROC_TILES_PER_SIDE = WORLD_SIZE / PROC_TILE;
export const REGION_CELL = 6144;
export const PROVINCE_SIZE = 24576;
export const REGION_CELLS_SIDE = 16;
export const PROVINCES_SIDE = 4;

export interface WorldRect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export function clampFocus(x: number, z: number): { x: number; z: number } {
  const cx = Number.isFinite(x) ? Math.max(-WORLD_HALF, Math.min(WORLD_HALF, x)) : 0;
  const cz = Number.isFinite(z) ? Math.max(-WORLD_HALF, Math.min(WORLD_HALF, z)) : 0;
  return { x: cx, z: cz };
}

export function worldXOfCol(col: number): number {
  return col * WORLD_CELL - WORLD_HALF + WORLD_CELL / 2;
}

export function worldZOfRow(row: number): number {
  return row * WORLD_CELL - WORLD_HALF + WORLD_CELL / 2;
}

export function worldColOfX(x: number): number {
  return Math.floor((x + WORLD_HALF) / WORLD_CELL);
}

export function worldRowOfZ(z: number): number {
  return Math.floor((z + WORLD_HALF) / WORLD_CELL);
}

function clampCell(v: number): number {
  return Math.max(0, Math.min(WORLD_CELLS_PER_SIDE - 1, v));
}

export function worldCellOf(x: number, z: number): { col: number; row: number } {
  return { col: clampCell(worldColOfX(x)), row: clampCell(worldRowOfZ(z)) };
}

export function regionCellRect(col: number, row: number): WorldRect {
  const minX = col * REGION_CELL - WORLD_HALF;
  const minZ = row * REGION_CELL - WORLD_HALF;
  return { minX, minZ, maxX: minX + REGION_CELL, maxZ: minZ + REGION_CELL };
}

export function provinceRect(pc: number, pr: number): WorldRect {
  const minX = pc * PROVINCE_SIZE - WORLD_HALF;
  const minZ = pr * PROVINCE_SIZE - WORLD_HALF;
  return { minX, minZ, maxX: minX + PROVINCE_SIZE, maxZ: minZ + PROVINCE_SIZE };
}
