/** 实体 key/世界坐标/世界空间查询（委托 worldData 单源索引）。 */
import { LAYOUT_SEED } from "./layoutConstants.ts";
import {
  getWorldData,
  entityKey,
  parseEntityKey,
  worldColOfCell,
  worldRowOfCell,
  worldXOfCol,
  worldZOfRow,
  worldColOfX,
  worldRowOfZ,
  entityAt as worldEntityAt,
  entitiesInRect as worldEntitiesInRect,
  type EntityType,
  type WorldEntity,
  type ParsedEntityKey,
} from "./worldData.ts";

export { PROC_TILES_PER_SIDE } from "./worldCoords.ts";
export {
  entityKey,
  parseEntityKey,
  worldColOfCell,
  worldRowOfCell,
  worldXOfCol,
  worldZOfRow,
  worldColOfX,
  worldRowOfZ,
  type EntityType,
  type WorldEntity,
  type ParsedEntityKey,
};

export const MAX_TILES_PER_QUERY = 64;

export function entityAt(seed: number = LAYOUT_SEED, key: string): WorldEntity | null {
  return worldEntityAt(getWorldData(seed), key);
}

export function entitiesInRect(
  seed: number = LAYOUT_SEED,
  rect: { minX: number; minZ: number; maxX: number; maxZ: number },
  types?: readonly EntityType[],
): WorldEntity[] {
  return worldEntitiesInRect(getWorldData(seed), rect, types);
}
