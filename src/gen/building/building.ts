/*
 * Vendor-aligned building generator main loop (Phase 2a: full item generation).
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   building() split@275115 (L1262) + item generators C7/v7/A7, Qy/Wy/Xy/Yy,
 *   ay/ry/ly/cy/oy, sy/ny, Ng/Bg/Dg/qg/Bh/fg, I7/T7, B7, l7, Oy.
 *
 * branch-justification: ①本文件按 vendor `building()` 逐序复刻，分支条件比较的 part kind / block kind
 *   （slab/wall/lintel/inner/furniture/fixture/roof/ramp/sign/prop/h/D/H/R/T/M/E/O/A/b/r/k/e/q/w 等）
 *   是冻结 oracle 的数据判别字段，必须字面量才能与 vendor fixture 逐项/逐 id 对齐；
 *   ②改成配置字段会偏离 oracle 契约、无法通过 STRUCT_PARTS/GEN_FULL 对拍（与 part.ts P2a 同口径）。
 */
import {
  FLOOR_H,
  RAMP_DEPTH,
  RAMP_RAIL_ANGLE,
  RAMP_WIDTH,
  SIGN_SIZE,
  SIGN_Z_OFFSET,
  SLAB_THICKNESS,
  SLAB_TOP_OFFSET,
  WALL_OFFSET,
  WALL_THICKNESS,
  tileIndex,
} from "../layout";
import { deriveStyleLook } from "../data/styles";
import type { StylePaletteRow } from "../data/styles";
import type { Block, District, Part, PartContext, SkippedPart } from "../types";
import { currentArenaParams, partitionOffsets } from "./part";
import { makeGenApi } from "./api";
import { C7 } from "./facadeDefault";
import { Qy, Xy, Yy } from "./facadeRetail";
import { ay, cy, ly, oy, ry } from "./facadeTraditional";
import { ny, sy } from "./facadeSakura";
import { Dg, Ng, qg } from "./facadeNeon";
import { I7 } from "./roofClutter";
import { B7 } from "./interiorArt";
import { l7 } from "./signs";
import { Oy } from "./props";

export interface BuildingContext extends PartContext {
  district: District;
  rand: () => number;
  tide?: unknown;
}

const RAMP_STEPS = 18;
const RAMP_RAIL_X = 6.14;
const RAMP_HANDRAIL_H = 2.64;
const RAMP_HANDRAIL_Y0 = 2.2;
const EDGE_WORLD = -496;
const CELL_SHIFT = 32;

type WallPart = Part | SkippedPart;

/**
 * Vendor z7 is called through core.runVendorBuilding's -496 edge proxy: the second read of x/z
 * (+32) feeds z7 while geometry keeps raw coords. With __world* fields present the derived values
 * do not use the cell indices, but keep the same effective coordinates for parity.
 */
function deriveStyleForBuilding(block: Block): StylePaletteRow {
  const look = {
    x: block.x === EDGE_WORLD ? block.x + CELL_SHIFT : block.x,
    z: block.z === EDGE_WORLD ? block.z + CELL_SHIFT : block.z,
    floors: block.floors,
    style: block.style,
    variant: block.variant,
    design: block.design,
    __worldStyle: block.__worldStyle,
    __worldVariant: block.__worldVariant,
    __worldDesign: block.__worldDesign,
  };
  const palette = deriveStyleLook(look);
  block.style = look.style;
  block.variant = look.variant;
  block.design = look.design;
  return palette;
}

export function buildBuilding(ctx: BuildingContext, block: Block): void {
  const api = makeGenApi(ctx);
  const t = block.x;
  const s = block.z;
  const n = block.floors;
  const rand = ctx.rand;
  const r = ctx.district === "sakura";
  const l = ctx.district === "neon";
  const palette = deriveStyleForBuilding(block);
  const c = palette[5];
  const style = block.style ?? 0;
  const params = currentArenaParams();
  const partitionCount = params?.partitions ?? 2;

  for (let d = 0; d <= n; d += 1) {
    const h = d * FLOOR_H + SLAB_TOP_OFFSET;
    const f = d === n;
    for (let p = 0; p < 6; p += 1) {
      for (let m = 0; m < 6; m += 1) {
        if (p === 0 && m > 0 && m < 5 && d > 0) continue;
        const g = t - 7.5 + p * 3;
        const y = s - 7.5 + m * 3;
        const slab = api.part(block, d, "slab", g, h - SLAB_THICKNESS / 2, y, 3, SLAB_THICKNESS, 3);
        api.add(
          f ? "concrete" : d ? "oak" : "tile",
          f ? 12502730 : d % 2 ? 14396802 : 15986143,
          g,
          h - SLAB_THICKNESS / 2,
          y,
          3,
          SLAB_THICKNESS,
          3,
          slab,
        );
      }
    }
    if (f) {
      if (l) {
        qg(api, block, d, h);
        continue;
      }
      if (block.retail) {
        Yy(api, block, d, h);
        continue;
      }
      if (block.traditional) {
        ly(api, block, d, h);
        continue;
      }
      // branch-justification: kind "h" 是 map 表冻结的建筑类别（vendor oy 分支）
      if (block.kind === "h") {
        oy(api, block, d, h);
        continue;
      }
      api.part(block, d, "roof", t, h + 1.45, s - 4.9, 6, 2.9, 4.2);
      for (const side of [-1, 1]) api.part(block, d, "roof", t + 4 * side, h + 0.75, s + 2, 3.5, 1.5, 3);
      for (const side of [-1, 1]) {
        for (let m = 0; m < 2; m += 1) {
          api.part(
            block,
            d,
            "roof",
            t + (m ? 8.9 * side : 0),
            h + 0.28,
            s + (m ? 0 : 8.9 * side),
            m ? 0.22 : 18,
            0.56,
            m ? 18 : 0.22,
          );
        }
      }
      continue;
    }
    for (let p = 0; p < 4; p += 1) {
      const m = p % 2 ? 1 : -1;
      const g = p < 2;
      for (let y = 0; y < 6; y += 1) {
        const b = y * 3 - 7.5;
        const w = t + (g ? b : m * WALL_OFFSET);
        const x = s + (g ? m * WALL_OFFSET : b);
        const v = !d && g && (y === 2 || y === 3);
        const C = api.part(
          block,
          d,
          v ? "lintel" : "wall",
          w,
          h + (v ? 3.025 : FLOOR_H * 0.5),
          x,
          g ? 3 : WALL_THICKNESS,
          v ? 0.69 : FLOOR_H,
          g ? WALL_THICKNESS : 3,
        ) as WallPart;
        if (l) Ng(api, block, C, g, m, y, h);
        else if (block.retail) Qy(api, block, C, g, m, y, h);
        else if (block.traditional) ay(api, block, C, g, m, y, h);
        else if (r) sy(api, block, C, g, m, y, h);
        else C7(api, block, C, g, m, y, h, rand);
      }
      if (g && !d) {
        const signPart = api.part(
          block,
          0,
          "sign",
          t,
          h + 3,
          s + m * SIGN_Z_OFFSET,
          SIGN_SIZE.w,
          SIGN_SIZE.h,
          SIGN_SIZE.d,
        ) as WallPart;
        if (l) Dg(api, block, signPart, m);
        else if (block.retail) Xy(api, block, signPart, m);
        else if (block.traditional) ry(api, block, signPart, m);
        else if (r) ny(api, block, signPart, m);
      }
    }
    const ramp = api.part(block, d, "ramp", t - 7.42, h + FLOOR_H / 2, s, RAMP_WIDTH, FLOOR_H, RAMP_DEPTH);
    for (let p = 0; p < RAMP_STEPS; p += 1) {
      api.add(
        "wall",
        r ? 8999226 : 11318714,
        ramp.x,
        h + 0.2 * p + 0.095,
        s + 5.9 - ((p + 0.5) * RAMP_DEPTH) / RAMP_STEPS,
        RAMP_WIDTH,
        0.215,
        0.67,
        ramp,
      );
    }
    api.add("wall", 4351098, t - RAMP_RAIL_X, h + RAMP_HANDRAIL_H, s, 0.08, 0.09, 12.34, ramp, 0, RAMP_RAIL_ANGLE);
    for (let p = -5; p <= 5; p += 2.5) {
      api.add("wall", 6451837, t - RAMP_RAIL_X, h + RAMP_HANDRAIL_Y0 - (FLOOR_H * p) / RAMP_DEPTH, s + p, 0.05, 0.93, 0.05, ramp);
    }
    // branch-justification: 传统楼或 kind "h" 走 cy 内装分支并跳过普通家具（vendor building 顺序）
    if (block.traditional || block.kind === "h") {
      cy(api, block, d, h);
      continue;
    }
    for (const p of [-1, 1] as const) {
      for (const x of partitionOffsets(partitionCount, p)) {
        const v = api.part(block, d, "inner", t + 2.2, h + 1.66, s + x + p * 0.05, 0.14, 3.31, 4.65);
        api.add("wall", d % 2 ? 11387586 : 14931133, v.x, v.y, v.z, 0.14, v.h, v.d, v);
        api.add("wall", c, v.x + 0.08, h + 1.22, v.z, 0.03, 0.21, 4.65, v);
      }
      const m = t + 5.36;
      const g = s + p * 4.45;
      const y = api.part(block, d, "furniture", m, h + 0.51, g, 3, 1.02, 1.8);
      api.add("wall", 10248515, m, h + 0.81, g, 2.94, 0.12, 1.35, y);
      for (const x of [-1, 1]) api.add("wall", 3819090, m + 1.22 * x, h + 0.39, g, 0.13, 0.79, 1.24, y);
      api.add("wall", 2175556, m, h + 1.29, g, 1.08, 0.72, 0.12, y);
      api.add("light", 6071729, m, h + 1.29, g - p * 0.07, 0.94, 0.55, 0.025, y);
      api.add("wall", 4544361, m, h + 0.27, g - p * 1.14, 0.65, 0.54, 0.62, y);
      api.add("wall", c, m, h + 0.81, g - p * 1.4, 0.66, 0.66, 0.11, y);
      if (d % 2 === 0) {
        const shelf = api.part(block, d, "furniture", t - 1.09, h + 0.98, s + p * 3.65, 0.69, 1.96, 2.36);
        api.add("wall", 9854018, shelf.x, shelf.y, shelf.z, 0.64, 1.96, 2.32, shelf);
        for (let v = 0; v < 3; v += 1) {
          for (let M = 0; M < 4; M += 1) {
            api.add(
              "wall",
              [14793607, 4627873, 12012088, 15328981][(M + v) % 4],
              shelf.x + 0.34,
              h + 0.42 + v * 0.56,
              shelf.z - 0.78 + 0.52 * M,
              0.06,
              0.41,
              0.46,
              shelf,
            );
          }
        }
      } else {
        const table = api.part(block, d, "fixture", t - 2.95, h + 0.02, s + p * 4.8, 4, 0.03, 2.6, false);
        api.add("wall", 5868954, table.x, table.y, table.z, 4, 0.025, 2.6, table);
      }
      const b = api.part(block, d, "furniture", t - 3.1, h + 0.43, s + p * 6.8, 3.1, 0.86, 1.24);
      api.add("wall", c, b.x, b.y - 0.19, b.z, 3.1, 0.45, 1.2, b);
      api.add("wall", c, b.x, b.y + 0.2, b.z + p * 0.52, 3.1, 0.72, 0.21, b);
      const strip = api.part(block, d, "fixture", t, h + 3.28, s + p * 4, 2.3, 0.06, 0.3, false);
      api.add("light", 16773060, strip.x, strip.y, strip.z, strip.w, strip.h, strip.d, strip);
    }
  }
  if (!l && !block.traditional && !block.retail && block.kind !== "h") I7(api, block, style);
  if (!block.kind) l7(api, block, style);
  if (!r || block.kind === "o" || block.kind === "a") B7(api, block, style);
  block.roofRise = Math.max(...block.layers[block.floors].map((p) => p.box.max.y)) - block.floors * FLOOR_H;
  block.tiles = block.layers.map((layer) => {
    const slots: (Part | null)[] = new Array(36);
    for (const p of layer) {
      p.tile = tileIndex(block, p.x, p.z);
      if (p.kind === "slab") slots[p.tile] = p;
    }
    return slots;
  });
  block.facades = block.layers
    .slice(0, block.floors)
    .map((layer) => layer.filter((p) => p.kind === "wall" || p.kind === "lintel"));
  block.shell = block.parts.filter((p) => p.kind === "wall" || p.kind === "slab").length;
  Oy(api, block);
}

export function createBuildingContext(
  district: District,
  rand: () => number,
  overrides: Partial<Omit<BuildingContext, "district" | "rand">> = {},
): BuildingContext {
  return {
    parts: [],
    batches: {},
    span: 160,
    large: false,
    district,
    rand,
    ...overrides,
  };
}
