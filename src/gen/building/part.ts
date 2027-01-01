import { Box3, Color, Euler, Matrix4, Vector3 } from "three";
import type { ArenaParams, Batch, Block, Item, Part, PartContext, SkippedPart } from "../types";

/** Vendor `Fh`: types batched per 64m bucket around the owner block (others use 192m if large). */
export const FH_TYPES: readonly string[] = [
  "wall",
  "trim",
  "pane",
  "light",
  "pole",
  "leaf",
  "stone",
  "tile",
  "concrete",
  "redbrick",
  "oak",
  "stucco",
  "shoji",
  "hip",
  "chochin",
  "ncTube",
  "ncCorner",
  "ncArc",
  "nvCrown",
  "nvGrid",
];
export const FH_SET: ReadonlySet<string> = new Set(FH_TYPES);

/** Vendor `ab` (exported as Z7): non-shadow-casting item types. */
export const NO_PROJECT_TYPES: readonly string[] = [
  "light",
  "glass",
  "pane",
  "tower",
  "apt",
  "loft",
  "seaview",
  "paving",
  "interiorArt",
  "lampGlow",
  "shopSigns",
  "asphalt",
  "water",
  "lawn",
  "shoji",
  "ncTube",
  "ncRing",
  "ncArc",
  "ncPrint",
  "ncAd",
  "ncTall",
  "nvLampLED",
  "nvRing",
  "wyvern",
  "wyvernWing",
  "jpLens",
  "jpPlate0",
  "jpPlate1",
  "jpPlate2",
  "jpPlate3",
  "jpType",
  "jpBanner",
  "jpScreen",
  "jpRibbon",
  "jpLogo",
];
export const NO_PROJECT_SET: ReadonlySet<string> = new Set(NO_PROJECT_TYPES);

/** Full vendor city.mats key list in constructor/init order (index 0..29 are the constructor base). */
export const MATERIAL_KEYS: readonly string[] = [
  "tide",
  "trim",
  "arch",
  "pane",
  "asphalt",
  "water",
  "oak",
  "loft",
  "seaview",
  "wall",
  "lawn",
  "paving",
  "stone",
  "brick",
  "rubble",
  "glass",
  "light",
  "tower",
  "apt",
  "leaf",
  "pole",
  "car",
  "ped",
  "zinc",
  "clay",
  "tile",
  "stucco",
  "redbrick",
  "concrete",
  "membrane",
  "interiorArt",
  "lampGlow",
  "shopSigns",
  "hip",
  "gable",
  "canopyL",
  "canopy",
  "canopyR",
  "torii",
  "chochin",
  "snowPeak",
  "shoji",
  "maru",
  "kawa",
  "onsen",
  "books",
  "nvPalm",
  "nvCrown",
  "nvLamp",
  "nvLampLED",
  "nvSeat",
  "nvGrid",
  "nvBar",
  "nvRing",
  "nvGem",
  "wyvern",
  "wyvernWing",
  "ncArc",
  "ncRing",
  "ncTube",
  "ncDrum",
  "ncCorner",
  "ncWire",
  "jpLamp",
  "jpSignal",
  "jpFence",
  "jpBike",
  "jpTrunk",
  "jpCrown",
  "jpLens",
  "jpPlate0",
  "jpPlate1",
  "jpPlate2",
  "jpPlate3",
  "belfry",
  "pagoda",
  "lookout",
  "skyTruss",
  "flowerRail",
  "pavilion",
  "florist",
  "shade",
  "izakaya",
  "arcade",
  "brackets",
  "pendant",
];
export const BASE_MATERIAL_KEYS: readonly string[] = MATERIAL_KEYS.slice(0, 30);

export function materialKeyOf(type: string): string {
  return type;
}

/**
 * Batch key rule (vendor `lb.add`):
 *   local = owner?.b exists && (large || FH.has(type))
 *   Fh types: 64m bucket around the OWNER BLOCK coords; other types: 192m bucket when large,
 *   otherwise a single global batch named after the type.
 */
export function batchKeyFor(type: string, owner: Part | SkippedPart | null | undefined, span: number, large = false): string {
  const block = owner && owner.b ? owner.b : null;
  const local = !!block && (large || FH_SET.has(type));
  if (!local) return type;
  const bucket = FH_SET.has(type) ? 64 : 192;
  return `${type}_${Math.floor((block!.x + span) / bucket)}_${Math.floor((block!.z + span) / bucket)}`;
}

const _addRot = new Matrix4();
const _addEuler = new Euler(0, 0, 0, "YXZ");
const _addScale = new Vector3();

/**
 * Vendor `lb.add(type, color, x, y, z, w, h, d, owner=null, yaw=0, roll=0)`.
 * P2b: if owner is a skipped part (`owner.skip`), returns null and creates no batch/item.
 */
export function add(
  ctx: PartContext,
  type: string,
  color: number | Color,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  owner: Part | SkippedPart | null = null,
  yaw = 0,
  roll = 0,
): Item | null {
  if (owner && owner.skip) return null;
  const block = owner && owner.b ? owner.b : null;
  const local = !!block && (!!ctx.large || FH_SET.has(type));
  const key = batchKeyFor(type, owner, ctx.span, !!ctx.large);
  let batch: Batch | undefined = ctx.batches[key];
  if (!batch) {
    batch = { items: [], type, local };
    ctx.batches[key] = batch;
  }
  _addEuler.set(roll, yaw, 0, "YXZ");
  _addScale.set(w, h, d);
  _addRot.makeRotationFromEuler(_addEuler);
  _addRot.scale(_addScale).setPosition(x, y, z);
  const item: Item = { b: batch, i: batch.items.length, m: _addRot.clone(), c: new Color(color) };
  batch.items.push(item);
  if (owner) owner.items.push(item);
  return item;
}

export function furnitureHash(x: number, y: number, z: number): number {
  return Math.abs(Math.sin(x * 12.9898 + z * 78.233 + y * 37.719));
}

export function currentArenaParams(): ArenaParams | undefined {
  return (globalThis as { __ARENA_PARAMS__?: ArenaParams }).__ARENA_PARAMS__;
}

/**
 * Vendor `lb.part(block, f, kind, x, y, z, w, h, d, solid=true)`.
 * P2a: for furniture/fixture parts when params.furniture !== 1, skip when
 * |sin(x*12.9898 + z*78.233 + y*37.719)| >= params.furniture; skipped parts are returned
 * with skip/dead and are NOT pushed into parts/layers and get no id.
 */
export function part(
  ctx: PartContext,
  block: Block | null,
  f: number,
  kind: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  solid = true,
  params: ArenaParams | undefined = currentArenaParams(),
): Part | SkippedPart {
  const box = new Box3();
  box.min.set(x - w / 2, y - h / 2, z - d / 2);
  box.max.set(x + w / 2, y + h / 2, z + d / 2);
  // branch-justification: ①② 这是 P2a 补丁对 vendor `part()` 的家具/固定件密度守卫逐字复刻（vendor-patch.mjs B2A_ORIG/B2A_NEW）；"furniture"/"fixture" 是 vendor 数据口径的 part kind（非兵种/角色名），改成配置字段会偏离 oracle、无法逐字对拍（GEN/DIGEST 判据）
  if (params && (kind === "furniture" || kind === "fixture") && params.furniture !== 1) {
    const threshold = params.furniture;
    if (threshold !== undefined && furnitureHash(x, y, z) >= threshold) {
      return { b: block, f, kind, x, y, z, w, h, d, solid, items: [], dead: true, skip: true, box };
    }
  }
  const p: Part = {
    b: block,
    f,
    kind,
    x,
    y,
    z,
    w,
    h,
    d,
    solid,
    items: [],
    dead: false,
    box,
    id: ctx.parts.length,
  };
  ctx.parts.push(p);
  if (block) {
    block.parts.push(p);
    block.layers[f].push(p);
  }
  return p;
}

/**
 * Vendor P1 partition offsets for one side (p = -1 or 1):
 *   count = clamp(0, 8, floor(partitions ?? 2))
 *   count === 1 -> [0], else -3.85 + 7.7*k/(count-1) for k=0..count-1
 *   offset 0 belongs to side -1; nonzero offsets belong to sign(offset).
 */
export function partitionOffsets(partitions: number | undefined, side: -1 | 1): number[] {
  const count = Math.max(0, Math.min(8, Math.floor(partitions ?? 2)));
  const out: number[] = [];
  for (let k = 0; k < count; k += 1) {
    const v = count === 1 ? 0 : -3.85 + (7.7 * k) / (count - 1);
    const owner: -1 | 1 = v === 0 ? -1 : v > 0 ? 1 : -1;
    if (owner === side) out.push(v);
  }
  return out;
}

export function partitionsOf(partitions: number | undefined): { "-1": number[]; "1": number[] } {
  return { "-1": partitionOffsets(partitions, -1), "1": partitionOffsets(partitions, 1) };
}
