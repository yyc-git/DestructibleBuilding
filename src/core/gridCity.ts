/** arch v2 A：城市/城镇最简单 32m grid 方格生成（每格一栋，无 WFC / 无树 / 无道具 / 无路，纯函数）。 */
import {
  WORLD_CELLS_PER_SIDE,
  worldCellOf,
  worldXOfCol,
  worldZOfRow,
} from "./worldCoords.ts";
import { buildingStyleFieldsOf } from "./layout.ts";
import { styleForWorld, type District } from "./style.ts";
import { insideFootprint, regionAt, type RegionKind } from "./regionGenLayer.ts";

export interface BuildingGridSpec {
  key: string;
  worldCol: number;
  worldRow: number;
  x: number;
  z: number;
  district: District;
  kind: string;
  floors: number;
  style: number;
  variant: number;
  design: number;
  designHigh: boolean;
  partitions: number;
  furniture: number;
  retail: boolean;
  traditional: boolean;
  yaw: number;
  modelId: string;
  regionId: string;
  regionKind: RegionKind;
  inCityTownFootprint: boolean;
}

/** 纯函数：不接收 level/window/focus/camera；同 seed + 同格永远同记录。 */
export function buildingGridSpecAt(
  seed: number,
  worldCol: number,
  worldRow: number,
): BuildingGridSpec | null {
  if (worldCol < 0 || worldRow < 0 || worldCol >= WORLD_CELLS_PER_SIDE || worldRow >= WORLD_CELLS_PER_SIDE) {
    return null;
  }
  const x = worldXOfCol(worldCol);
  const z = worldZOfRow(worldRow);
  const site = regionAt(seed, x, z);
  // branch-justification: ①site.kind 是区域包输出契约的封闭枚举（city/town/nature）；②按 kind 分派属数据语义本身
  if ((site.kind !== "city" && site.kind !== "town") || !insideFootprint(site, x, z)) return null;
  const district = styleForWorld(seed, x, z);
  const fields = buildingStyleFieldsOf(seed, worldCol, worldRow, district);
  // entityKey("building", col, row, 0) 公式 = b:col,row（worldData.ts 保留同公式，避免循环依赖）
  const key = `b:${worldCol},${worldRow}`;
  return {
    key,
    worldCol,
    worldRow,
    x,
    z,
    district,
    kind: fields.kind,
    floors: fields.floors,
    style: fields.style,
    variant: fields.variant,
    design: fields.design,
    designHigh: fields.designHigh,
    partitions: fields.partitions,
    furniture: fields.furniture,
    retail: fields.retail,
    traditional: fields.traditional,
    yaw: fields.yaw,
    modelId: fields.modelId,
    regionId: site.id,
    regionKind: site.kind,
    inCityTownFootprint: true,
  };
}

export { worldCellOf };
