/** L3 1024m tile / 块 spec 纯函数（单源 worldData.cellLookAt；固定窗已由 LOD 4 档替换）。 */
import { cellLookAt, getWorldData } from "./worldData.ts";
import {
  FULL_GRID_ORIGIN,
  GLOBAL_CELL,
  GLOBAL_COLS,
  neonBlockFieldsOf,
  type WindowBlock,
} from "./layout.ts";
import { worldXOfCol, worldZOfRow } from "./worldCoords.ts";

export const L3_TILE_CELLS = GLOBAL_COLS;
export const L3_TILE_METERS = L3_TILE_CELLS * GLOBAL_CELL;

export interface L3TileRef {
  tx: number;
  tz: number;
}

/** 32m 世界格 → 1024m K7 tile（多 host 划分）。 */
export function l3TileOfCell(worldCol: number, worldRow: number): L3TileRef {
  return { tx: Math.floor(worldCol / L3_TILE_CELLS), tz: Math.floor(worldRow / L3_TILE_CELLS) };
}

export function l3TileKeyOf(tx: number, tz: number): string {
  return `${tx},${tz}`;
}

/** host group 世界原点 = tile 首格世界格心 - FULL_GRID_ORIGIN（host 原点固定，不随相机重定心）。 */
export function l3TileOriginOf(tx: number, tz: number): { x: number; z: number } {
  return {
    x: worldXOfCol(tx * L3_TILE_CELLS) - FULL_GRID_ORIGIN,
    z: worldZOfRow(tz * L3_TILE_CELLS) - FULL_GRID_ORIGIN,
  };
}

/** tile 内世界格 → host 本地 32m 槽位（localO/localS/localX/localZ）。 */
export function l3TileSlotOf(
  worldCol: number,
  worldRow: number,
): { tx: number; tz: number; localO: number; localS: number; localX: number; localZ: number } {
  const { tx, tz } = l3TileOfCell(worldCol, worldRow);
  const localO = worldCol - tx * L3_TILE_CELLS;
  const localS = worldRow - tz * L3_TILE_CELLS;
  return {
    tx,
    tz,
    localO,
    localS,
    localX: GLOBAL_CELL * localO + FULL_GRID_ORIGIN,
    localZ: GLOBAL_CELL * localS + FULL_GRID_ORIGIN,
  };
}

/** 世界格 → K7 WindowBlock spec（单源 worldData.cellLookAt；不含 level/window/相机）。 */
export function windowBlockSpecAt(seed: number, worldCol: number, worldRow: number): WindowBlock | null {
  const look = cellLookAt(getWorldData(seed), worldCol, worldRow);
  if (!look.valid || look.park || look.lot !== "building") return null;
  const slot = l3TileSlotOf(worldCol, worldRow);
  const neon = neonBlockFieldsOf(worldCol, worldRow, look.x, look.z);
  return {
    col: worldCol,
    row: worldRow,
    x: look.x,
    z: look.z,
    district: look.district,
    kind: look.kind,
    floors: look.floors,
    style: look.style,
    variant: look.variant,
    design: look.design,
    designHigh: look.designHigh,
    partitions: look.partitions,
    furniture: look.furniture,
    retail: look.retail,
    traditional: look.traditional,
    park: false,
    lot: "building",
    buildingId: look.buildingId,
    big: look.big,
    chunkKey: "k7-tile",
    failed: Number.POSITIVE_INFINITY,
    lost: 0,
    ...neon,
    localO: slot.localO,
    localS: slot.localS,
    localX: slot.localX,
    localZ: slot.localZ,
  };
}
