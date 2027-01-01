/** Self-hosted block build seam (replaces vendorBlock/vendorBuilding/vendorParams): creates a gen DestroyCity/FxRoot and drives gen.buildBuilding per block. */
import type { Material } from "three";
import { buildBuilding, createBuildingContext } from "../gen/building/building";
import { DestroyCity } from "../gen/destroy/city";
import { FxRoot } from "../gen/destroy/stamp";
import { createAssetTextures, type AssetTextures } from "../gen/render/loader";
import { createCityMaterials } from "../gen/render/materials";
import { GLOBAL_CELL, GLOBAL_COLS, type District } from "./layout";

/** 自研实现版本标识（meta().implVersion）。 */
export const IMPL_VERSION = "v311-self";

export interface GenSpecLike {
  district: string;
  kind: string;
  retail: boolean;
  traditional: boolean;
  partitions: number;
  furniture: number;
  style: number;
  variant: number;
  design: number;
  channel?: number;
  back?: boolean;
  brand?: number;
  address?: number;
}

export interface GenCityRuntime {
  city: DestroyCity;
  mats: Record<string, Material>;
  textures: AssetTextures | undefined;
}

export interface GenSharedAssets {
  textures: AssetTextures | undefined;
  mats: Record<string, Material>;
}

/** 共享 host 纹理/材质表（K7Layer 持有一份；host 只引用不释放）。 */
export function createGenSharedAssets(withTextures = true): GenSharedAssets {
  const textures = withTextures ? createAssetTextures() : undefined;
  const mats = createCityMaterials(textures);
  return { textures, mats };
}

export function disposeGenSharedAssets(assets: GenSharedAssets | null): void {
  if (!assets) return;
  const seen = new Set<unknown>();
  for (const mat of Object.values(assets.mats ?? {})) {
    if (!mat || seen.has(mat)) continue;
    seen.add(mat);
    mat.dispose?.();
  }
  const textures = assets.textures;
  if (textures) {
    textures.ash?.dispose?.();
    for (const tex of Object.values<any>(textures.neon ?? {})) tex?.dispose?.();
  }
}

export const AUDIO_STUB = {
  play(): void {},
  stop(): void {},
  set(): void {},
  stomp(): void {},
  clear(): void {},
};

/**
 * Create one tile-host city: gen DestroyCity + material table (including patched `yn` shaders)
 * + the 32x32 map grid/span contract used by the L3 tile layer.
 */
export function createGenCity(
  scene: unknown,
  district: District,
  opts: { withTextures?: boolean; shared?: GenSharedAssets } = {},
): GenCityRuntime {
  const textures =
    opts.shared !== undefined
      ? opts.shared.textures
      : opts.withTextures === false
        ? undefined
        : createAssetTextures();
  const mats = opts.shared ? opts.shared.mats : createCityMaterials(textures);
  const city = new DestroyCity(scene, district, undefined, { mats });
  city.traffic = { tick(): void {}, reset(): void {}, crush(): void {} };
  city.walkers = [];
  city.cars = [];
  city.grid = GLOBAL_COLS;
  city.span = (GLOBAL_COLS * GLOBAL_CELL) / 2;
  return { city, mats, textures };
}

export function createGenFx(scene: unknown, city: DestroyCity): FxRoot {
  return new FxRoot(scene, AUDIO_STUB, city);
}

// branch-justification: ①neon 保留原大小写、bay/sakura 转小写，是 gen map/block 契约
//   （see gen/spec.ts kindForBlock）；②branch-justification 见 gen/data/maps.ts 冻结表。
export function kindForSpec(spec: Pick<GenSpecLike, "district" | "kind">): string {
  return spec.district === "neon" ? spec.kind : spec.kind.toLowerCase();
}

/** Stub block spec for the 32x32 tile grid (matches k7Destroy.stubBlock shape). */
export function callDistrictOfSpec(spec: Pick<GenSpecLike, "district" | "kind" | "traditional">): District {
  // branch-justification: ①bay + traditional/kind h 走 sakura 分支是 gen/spec.ts callDistrictOfSpec
  //   的冻结 map 口径；②枚举 district 只有 bay/sakura/neon。
  return spec.district === "bay" && (spec.traditional || kindForSpec(spec) === "h")
    ? "sakura"
    : (spec.district as District);
}

/** Copy stable worldData fields onto the block (gen reads __world* instead of cell tables). */
export function applyWorldFields(block: any, spec: GenSpecLike): void {
  block.kind = kindForSpec(spec);
  block.retail = spec.retail;
  block.traditional = spec.traditional;
  block.style = spec.style;
  block.variant = spec.variant;
  block.design = spec.design;
  block.__worldStyle = spec.style;
  block.__worldVariant = spec.variant;
  block.__worldDesign = spec.design;
  block.channel = spec.channel;
  block.back = spec.back;
  block.brand = spec.brand;
  block.address = spec.address;
}

/** Run gen.buildBuilding for one block with `__ARENA_PARAMS__` set and restored in `finally`. */
export function runGenBuilding(
  city: Pick<DestroyCity, "rand" | "span" | "parts" | "batches">,
  spec: GenSpecLike,
  block: any,
): void {
  const g = globalThis as { __ARENA_PARAMS__?: unknown };
  const prevParams = g.__ARENA_PARAMS__;
  const ctx = createBuildingContext(callDistrictOfSpec(spec), city.rand, {
    span: city.span,
    parts: city.parts,
    batches: city.batches,
  });
  g.__ARENA_PARAMS__ = {
    partitions: spec.partitions,
    furniture: spec.furniture,
    style: spec.style,
    variant: spec.variant,
    design: spec.design,
  };
  try {
    buildBuilding(ctx, block);
  } finally {
    if (prevParams === undefined) delete g.__ARENA_PARAMS__;
    else g.__ARENA_PARAMS__ = prevParams;
  }
}
