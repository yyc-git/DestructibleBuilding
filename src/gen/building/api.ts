import type { Color } from "three";
import type { Batch, Block, District, Item, Part, PartContext, SkippedPart } from "../types";
import { add, part } from "./part";

/**
 * Thin adapter exposing the vendor `lb` surface used by the item generators
 * (`add()` / `part()`), so ported generator bodies can keep their call shape.
 */
export interface GenApi {
  district: District;
  large: boolean;
  span: number;
  parts: Part[];
  batches: Record<string, Batch>;
  tide?: unknown;
  add(
    type: string,
    color: number | Color,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    owner?: Part | SkippedPart | null,
    yaw?: number,
    roll?: number,
  ): Item | null;
  part(
    block: Block | null,
    f: number,
    kind: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    solid?: boolean,
  ): Part | SkippedPart;
  mats?: Record<string, unknown>;
}

export interface GenApiContext extends PartContext {
  district: District;
  tide?: unknown;
}

export function makeGenApi(ctx: GenApiContext): GenApi {
  return {
    district: ctx.district,
    large: !!ctx.large,
    span: ctx.span,
    parts: ctx.parts,
    batches: ctx.batches,
    tide: ctx.tide,
    add(type, color, x, y, z, w, h, d, owner = null, yaw = 0, roll = 0) {
      return add(ctx, type, color, x, y, z, w, h, d, owner, yaw, roll);
    },
    part(block, f, kind, x, y, z, w, h, d, solid = true) {
      return part(ctx, block, f, kind, x, y, z, w, h, d, solid);
    },
  };
}

export type WallPart = Part | SkippedPart;
