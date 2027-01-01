import type { EffectDef, EffectParams, ParticleType } from "./schema";

export type RendererType = "billboard" | "streak" | "mesh";

export interface CompiledEffect {
  type: ParticleType;
  rendererType: RendererType;
  texture: string | null;
  blend: "normal" | "additive" | "none";
  geometry: string | null;
  material: string | null;
  maxParticles: number;
  seed: number;
  params: EffectParams;
}

export const TEXTURES = {
  smokePuff: "smoke-puff",
  spark: "spark",
  softCircle: "soft-circle",
} as const;

export const INTERNAL_RECIPE = {
  smoke: {
    lift: 0.25,
    drag: 1.6,
    spinMax: 0.8,
    sizeCurve: [
      [0, 0.4],
      [0.35, 1],
      [1, 1.5],
    ],
    alphaCurve: [
      [0, 1],
      [0.6, 0.65],
      [1, 0],
    ],
    texture: TEXTURES.smokePuff,
    blend: "normal",
  },
  spark: {
    drag: 0.4,
    lengthScale: 0.06,
    minLength: 0.08,
    maxLength: 1.2,
    sizeCurve: [
      [0, 1],
      [1, 0.3],
    ],
    color: {
      midTime: 0.6,
      midR: 1,
      midGFactor: 0.7,
      midBFactor: 0.4,
      midAFactor: 0.9,
      endRFactor: 0.8,
      endGFactor: 0.4,
      endBFactor: 0.25,
      endAFactor: 0,
    },
    texture: TEXTURES.spark,
    blend: "additive",
  },
  debris: {
    coneHalfAngleDeg: 55,
    gravity: -9.81,
    spinMax: 6,
    sizeCurve: [
      [0, 1],
      [0.8, 1],
      [1, 0],
    ],
    material: "lambert",
    blend: "none",
  },
} as const;

export function compileEffect(def: EffectDef): CompiledEffect {
  switch (def.type) {
    case "smoke":
      return {
        type: "smoke",
        rendererType: "billboard",
        texture: INTERNAL_RECIPE.smoke.texture,
        blend: INTERNAL_RECIPE.smoke.blend,
        geometry: null,
        material: null,
        maxParticles: def.maxParticles,
        seed: def.seed,
        params: def.params,
      };
    case "spark":
      return {
        type: "spark",
        rendererType: "streak",
        texture: INTERNAL_RECIPE.spark.texture,
        blend: INTERNAL_RECIPE.spark.blend,
        geometry: null,
        material: null,
        maxParticles: def.maxParticles,
        seed: def.seed,
        params: def.params,
      };
    case "debris":
      return {
        type: "debris",
        rendererType: "mesh",
        texture: null,
        blend: INTERNAL_RECIPE.debris.blend,
        geometry: def.params.shape === "tetrahedron" ? "tetrahedron" : "box",
        material: INTERNAL_RECIPE.debris.material,
        maxParticles: def.maxParticles,
        seed: def.seed,
        params: def.params,
      };
    default:
      throw new Error(`unsupported particle kind: ${String((def as { type?: unknown }).type)}`);
  }
}
