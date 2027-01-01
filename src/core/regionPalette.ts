/** arch v2 D：L4 区域地块调色板（纯色、无贴图；来源区域总览 canvas 颜色口径） */
import type { RegionKind } from "./regionGenLayer";

export interface RegionColorSet {
  base: number;
  frame: number;
  far: number;
}

export const REGION_PALETTE: Record<RegionKind, RegionColorSet> = {
  city: { base: 0xb98632, frame: 0xe8a33d, far: 0x6b5b3d },
  town: { base: 0x5fa4b6, frame: 0x6fc5d8, far: 0x486c75 },
  nature: { base: 0x477f53, frame: 0x4f9e5a, far: 0x3b5d43 },
};

export const REGION_KINDS: readonly RegionKind[] = ["city", "town", "nature"];
export const REGION_BOUNDARY_COLOR = 0x14181c;
export const PROVINCE_BORDER_COLOR = 0xff4d6d;

export function regionPaletteOf(kind: RegionKind): RegionColorSet {
  return REGION_PALETTE[kind];
}
