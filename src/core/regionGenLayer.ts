/** arch v2 A：region 层只输出 sites（三型区域数据）。 */
import * as R from "../region-gen/Main.bs.js";
import type {
  RegionKind,
  RegionSite,
  RegionStats,
} from "../region-gen/Main";
import type { WorldRect } from "./worldCoords.ts";

export type { RegionKind, RegionSite, RegionStats };

export const REGION_CELL = R.regionCell;
export const WORLD_SIZE = R.worldSize;
export const WORLD_HALF = R.worldSize / 2;
export const TOWN_SIZE = R.townSize;
export const CITY_SIZE = R.citySize;
export const NATURE_SIZE = R.natureSize;
export const GAP_MIN = R.gapMin;
export const PROVINCE_SIZE = R.provinceSize;
export const REGION_CELLS_SIDE = 16;
export const PROVINCES_SIDE = 4;

export interface RegionFullMap {
  sites: RegionSite[];
}

const fullCache = new Map<number, RegionFullMap>();

export function resetRegionCache(): void {
  fullCache.clear();
}

export function fullRegionMap(seed: number): RegionFullMap {
  let cached = fullCache.get(seed);
  if (!cached) {
    const sites = R.generateRegionMap(seed, R.worldSize) as RegionSite[];
    cached = { sites };
    fullCache.set(seed, cached);
  }
  return cached;
}

export function generateRegionMap(seed: number): RegionSite[] {
  return fullRegionMap(seed).sites;
}

function rectIntersectsSite(site: RegionSite, rect: WorldRect): boolean {
  return site.minX <= rect.maxX && site.maxX >= rect.minX && site.minZ <= rect.maxZ && site.maxZ >= rect.minZ;
}

export function regionsInRect(seed: number, rect: WorldRect): RegionSite[] {
  return fullRegionMap(seed).sites.filter((s) => rectIntersectsSite(s, rect));
}

export function regionCellOf(x: number, z: number): { col: number; row: number } {
  const clamp = (v: number) => Math.max(0, Math.min(REGION_CELLS_SIDE - 1, v));
  return {
    col: clamp(Math.floor((x + WORLD_HALF) / REGION_CELL)),
    row: clamp(Math.floor((z + WORLD_HALF) / REGION_CELL)),
  };
}

export function regionAt(seed: number, x: number, z: number): RegionSite {
  const cell = regionCellOf(x, z);
  const sites = fullRegionMap(seed).sites;
  return sites[cell.row * REGION_CELLS_SIDE + cell.col];
}

export function regionStats(seed: number): RegionStats {
  return R.regionStats(seed) as RegionStats;
}

export function provinceOf(site: RegionSite): { pc: number; pr: number; id: number } {
  const pc = Math.floor(site.cellCol / PROVINCES_SIDE);
  const pr = Math.floor(site.cellRow / PROVINCES_SIDE);
  return { pc, pr, id: pr * PROVINCES_SIDE + pc };
}

export function insideFootprint(site: RegionSite, x: number, z: number): boolean {
  return x >= site.minX && x <= site.maxX && z >= site.minZ && z <= site.maxZ;
}

export function siteKindAt(seed: number, x: number, z: number): RegionKind {
  return regionAt(seed, x, z).kind;
}

export function isCityOrTownAt(seed: number, x: number, z: number): boolean {
  const site = regionAt(seed, x, z);
  // branch-justification: ①site.kind 是区域包输出契约的封闭枚举（city/town/nature）；②无配置表可替代，按 kind 分派属数据语义本身
  return (site.kind === "city" || site.kind === "town") && insideFootprint(site, x, z);
}

export function regionCountSummary(seed: number): {
  stats: RegionStats;
  kinds: RegionKind[];
  provinces: number;
  sites: number;
} {
  const stats = regionStats(seed);
  return {
    stats,
    kinds: ["city", "town", "nature"],
    provinces: stats.provinces,
    sites: stats.cells,
  };
}
