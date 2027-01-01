export type ParticleType = "smoke" | "spark" | "debris";

export const PARTICLE_TYPES: readonly ParticleType[] = ["smoke", "spark", "debris"];

export function isParticleType(value: string): value is ParticleType {
  return PARTICLE_TYPES.some((t) => t === value);
}

export interface RangeValue {
  min: number;
  max: number;
}

export interface EffectParams {
  burst: number;
  rate: number;
  duration: number;
  lifetime: RangeValue;
  speed: RangeValue;
  size: RangeValue;
  color: number[];
  shape?: string;
  radius?: number;
  innerRadius?: number;
  gravity?: number;
}

export interface EffectDef {
  type: ParticleType;
  params: EffectParams;
  maxParticles: number;
  seed: number;
}

export interface ParticleModDef {
  schemaVersion: 1;
  id: string;
  kind: "particle";
  name: string;
  description: string;
  effects: Record<string, EffectDef>;
}

export interface CompiledPhase {
  name: string;
  at: number;
  interval?: number;
  effectRef: string;
  effectModId: string;
  effectId: string;
  position: [number, number, number];
  rotationY: number;
  seed?: number;
  params: Record<string, unknown>;
}

export interface SkillModDef {
  schemaVersion: 1;
  id: string;
  kind: "skill";
  name: string;
  phases: CompiledPhase[];
}

export interface ValidationIssue {
  code: string;
  path: string;
  message: string;
}

export type LoadResult<T> =
  | { ok: true; value: T; errors: ValidationIssue[] }
  | { ok: false; errors: ValidationIssue[] };

export const EFFECT_FIELDS = ["type", "params", "maxParticles", "seed"] as const;
export const DEFAULT_MAX_PARTICLES = 4096;
export const MAX_PARTICLES = 65536;
export const DEFAULT_SEED = 0;
export const MAX_SEED = 4294967295;

export interface IntFieldSpec {
  kind: "int";
  defaultValue: number;
  min: number;
  max: number;
}
export interface NumberFieldSpec {
  kind: "number";
  defaultValue: number;
  min: number;
  max: number;
}
export interface RangeFieldSpec {
  kind: "range";
  defaultValue: RangeValue;
  min: number;
  max: number;
  exclusiveMin?: boolean;
}
export interface EnumFieldSpec {
  kind: "enum";
  defaultValue: string;
  values: readonly string[];
}
export interface ColorFieldSpec {
  kind: "color";
  defaultValue: readonly number[];
  length: number;
}
export type ParamFieldSpec =
  | IntFieldSpec
  | NumberFieldSpec
  | RangeFieldSpec
  | EnumFieldSpec
  | ColorFieldSpec;

export const PARAM_SPECS: Record<ParticleType, Record<string, ParamFieldSpec>> = {
  smoke: {
    burst: { kind: "int", defaultValue: 100, min: 0, max: 100000 },
    rate: { kind: "number", defaultValue: 200, min: 0, max: 20000 },
    duration: { kind: "number", defaultValue: 0.8, min: 0, max: 3600 },
    lifetime: {
      kind: "range",
      defaultValue: { min: 0.8, max: 1.8 },
      min: 0,
      max: 60,
      exclusiveMin: true,
    },
    shape: { kind: "enum", defaultValue: "ring", values: ["ring", "sphere"] },
    radius: { kind: "number", defaultValue: 1.5, min: 0, max: 100 },
    innerRadius: { kind: "number", defaultValue: 0, min: 0, max: 100 },
    speed: { kind: "range", defaultValue: { min: 0.6, max: 2.4 }, min: 0, max: 200 },
    size: { kind: "range", defaultValue: { min: 0.5, max: 1.4 }, min: 0.01, max: 100 },
    color: { kind: "color", defaultValue: [0.65, 0.62, 0.57, 0.55], length: 4 },
  },
  spark: {
    burst: { kind: "int", defaultValue: 120, min: 0, max: 100000 },
    rate: { kind: "number", defaultValue: 0, min: 0, max: 20000 },
    duration: { kind: "number", defaultValue: 0.1, min: 0, max: 3600 },
    lifetime: {
      kind: "range",
      defaultValue: { min: 0.4, max: 0.9 },
      min: 0,
      max: 60,
      exclusiveMin: true,
    },
    radius: { kind: "number", defaultValue: 0.2, min: 0, max: 100 },
    speed: { kind: "range", defaultValue: { min: 6, max: 14 }, min: 0, max: 200 },
    size: { kind: "range", defaultValue: { min: 0.06, max: 0.12 }, min: 0.01, max: 100 },
    gravity: { kind: "number", defaultValue: -9.81, min: -100, max: 100 },
    color: { kind: "color", defaultValue: [1, 0.85, 0.45, 1], length: 4 },
  },
  debris: {
    burst: { kind: "int", defaultValue: 60, min: 0, max: 100000 },
    rate: { kind: "number", defaultValue: 0, min: 0, max: 20000 },
    duration: { kind: "number", defaultValue: 0.1, min: 0, max: 3600 },
    lifetime: {
      kind: "range",
      defaultValue: { min: 1.0, max: 1.6 },
      min: 0,
      max: 60,
      exclusiveMin: true,
    },
    radius: { kind: "number", defaultValue: 1.5, min: 0, max: 100 },
    innerRadius: { kind: "number", defaultValue: 0, min: 0, max: 100 },
    speed: { kind: "range", defaultValue: { min: 2.5, max: 6 }, min: 0, max: 200 },
    size: { kind: "range", defaultValue: { min: 0.08, max: 0.22 }, min: 0.01, max: 100 },
    shape: { kind: "enum", defaultValue: "box", values: ["box", "tetrahedron"] },
    color: { kind: "color", defaultValue: [0.56, 0.53, 0.47], length: 3 },
  },
};

export function cloneDefaultValue(spec: ParamFieldSpec): unknown {
  switch (spec.kind) {
    case "range":
      return { min: spec.defaultValue.min, max: spec.defaultValue.max };
    case "color":
      return spec.defaultValue.slice();
    default:
      return spec.defaultValue;
  }
}
