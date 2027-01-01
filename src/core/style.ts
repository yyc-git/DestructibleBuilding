/** 风格分配（STYLE_CELL = REGION_CELL = 6,144m）+ 整栋风格族映射（D2/D16/§7）。 */
import { REGION_CELL, REGION_CELLS_SIDE, WORLD_HALF } from "./worldCoords.ts";

export type District = "bay" | "sakura" | "neon";
export const DISTRICTS: readonly District[] = ["bay", "sakura", "neon"];
export const STYLE_CELL = REGION_CELL;
export const STYLE_CELLS_SIDE = REGION_CELLS_SIDE;

export const STYLE_FAMILY_PREFIX: Record<District, string> = {
  bay: "building_0_",
  sakura: "building_1_",
  neon: "building_2_",
};

/** 50 个整栋建筑 id（12/23/15 三族，同 k7Impact 原清单）。 */
export const BUILDING_IDS: readonly string[] = [
  "building_0_1_1_1",
  "building_0_1_1_2",
  "building_0_1_1_3",
  "building_0_1_2_1",
  "building_0_1_2_2",
  "building_0_1_2_3",
  "building_0_2_1_1",
  "building_0_2_2_1",
  "building_0_2_2_2",
  "building_0_2_2_3",
  "building_0_2_2_4",
  "building_0_3_3_1",
  "building_1_1_1_1",
  "building_1_1_1_2",
  "building_1_1_1_3",
  "building_1_1_1_4",
  "building_1_1_1_5",
  "building_1_1_1_6",
  "building_1_1_1_7",
  "building_1_1_1_8",
  "building_1_1_1_9",
  "building_1_2_1_1",
  "building_1_2_1_2",
  "building_1_2_2_1",
  "building_1_2_2_2",
  "building_1_2_2_3",
  "building_1_2_2_4",
  "building_1_2_2_5",
  "building_1_2_2_6",
  "building_1_2_2_7",
  "building_1_2_2_8",
  "building_1_2_2_9",
  "building_1_3_3_1",
  "building_1_3_3_2",
  "building_2_1_1_1",
  "building_2_1_1_2",
  "building_2_1_1_3",
  "building_2_1_1_4",
  "building_2_1_1_5",
  "building_2_1_1_6",
  "building_2_1_1_7",
  "building_2_1_1_8",
  "building_2_1_1_9",
  "building_2_2_2_1",
  "building_2_2_2_2",
  "building_2_2_2_3",
  "building_2_2_2_4",
  "building_2_2_2_5",
  "building_2_2_2_6",
  "building_2_2_2_7",
];

/** 同 layout.ts mix32 实现（此处内联避免 layout ↔ style 循环依赖）。 */
export function styleMix32(...parts: number[]): number {
  let h = 0x9e3779b9;
  for (const part of parts) {
    h ^= (part | 0) + 0x9e3779b9 + (h << 6) + (h >>> 2);
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
  }
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function styleCellOf(x: number, z: number): { cx: number; cz: number } {
  const clampCell = (v: number) => Math.max(0, Math.min(STYLE_CELLS_SIDE - 1, v));
  return {
    cx: clampCell(Math.floor((x + WORLD_HALF) / STYLE_CELL)),
    cz: clampCell(Math.floor((z + WORLD_HALF) / STYLE_CELL)),
  };
}

export function cityStyleOf(seed: number, cx: number, cz: number): District {
  return DISTRICTS[styleMix32(seed, 0x5354, cx, cz) % DISTRICTS.length];
}

export function styleForWorld(seed: number, x: number, z: number): District {
  const cell = styleCellOf(x, z);
  return cityStyleOf(seed, cell.cx, cell.cz);
}

export function styleFamilyOfBuildingId(id: string): District | null {
  for (const d of DISTRICTS) {
    if (id.startsWith(STYLE_FAMILY_PREFIX[d])) return d;
  }
  return null;
}

export function familyBuildingIds(district: District): string[] {
  const prefix = STYLE_FAMILY_PREFIX[district];
  return BUILDING_IDS.filter((id) => id.startsWith(prefix));
}

/** 仅数据残留：该资产已下线、不再发起请求；路径仅用于世界数据投影字段。 */
export function wholeBuildingAssetPath(id: string): string {
  return `assets/buildings/${id}.glb`;
}

function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export interface WholeBuildingChoice {
  buildingId: string;
  assetPath: string;
  styleFamily: District;
}

export function pickWholeBuildingForStyle(
  seed: number,
  cellKey: string,
  sourceId: string,
  district: District,
): WholeBuildingChoice {
  const family = familyBuildingIds(district);
  const idx = styleMix32(seed, 0x5742, hashString(cellKey), hashString(sourceId)) % family.length;
  const buildingId = family[idx];
  return { buildingId, assetPath: wholeBuildingAssetPath(buildingId), styleFamily: district };
}
