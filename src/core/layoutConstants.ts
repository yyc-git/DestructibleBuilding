/** L1 全局 32×32 网格常量（独立模块，避免 layout 循环依赖） */
export const GLOBAL_COLS = 32;
export const GLOBAL_ROWS = 32;
export const GLOBAL_CELLS = GLOBAL_COLS * GLOBAL_ROWS;
export const GLOBAL_CELL = 32;
export const GLOBAL_HALF = 496;
export const FULL_GRID_ORIGIN = -GLOBAL_HALF;
export const LAYOUT_SEED = 20261217;

/** 世界坐标所在全局格（唯一实现：格心 32*col - GLOBAL_HALF，四舍五入到最近格心；layout 共用） */
export function globalCellOf(x: number, z: number): { col: number; row: number } {
  const col = Math.max(0, Math.min(GLOBAL_COLS - 1, Math.round((x + GLOBAL_HALF) / GLOBAL_CELL)));
  const row = Math.max(0, Math.min(GLOBAL_ROWS - 1, Math.round((z + GLOBAL_HALF) / GLOBAL_CELL)));
  return { col, row };
}
