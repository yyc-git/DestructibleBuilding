import type { RegionKind, RegionSite, RoadTile, ForestTree, RegionQuery, RegionStats } from "./Main";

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
export type { RegionKind, RegionSite, RoadTile, ForestTree, RegionQuery, RegionStats };
