export type RegionKind = "city" | "town" | "nature";

export interface RegionSite {
  id: string;
  kind: RegionKind;
  cellCol: number;
  cellRow: number;
  centerX: number;
  centerZ: number;
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  regionSeed: number;
  styleSeed: number;
}

export interface RoadTile {
  x: number;
  z: number;
  tileId: number;
  dir: number;
  width: number;
}

export interface ForestTree {
  x: number;
  z: number;
  resourceId: number;
  yaw: number;
  scale: number;
}

export interface RegionQuery {
  regions: RegionSite[];
  roads: RoadTile[];
  forestTrees: ForestTree[];
}

export interface RegionStats {
  cells: number;
  provinces: number;
  city: number;
  town: number;
  nature: number;
}

export const regionCell: number;
export const worldSize: number;
export const townSize: number;
export const citySize: number;
export const natureSize: number;
export const gapMin: number;
export const provinceSize: number;
export function generateRegionMap(seed: number, worldSize: number): RegionSite[];
export function queryRect(
  seed: number,
  worldSize: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): RegionQuery;
export function regionAt(seed: number, worldSize: number, x: number, z: number): RegionSite | undefined;
export function regionStats(seed: number): RegionStats;
