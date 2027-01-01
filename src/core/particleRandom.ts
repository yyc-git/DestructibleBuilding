/** 脚落地粒子三预设映射 + 合法范围随机参数 + seed。 */
import { PARAM_SPECS, type ParticleType } from "../particle/core/schema";
import { mix32, mulberry32 } from "./layout";
import { validateParamsWithSpecs } from "./particleValidate";

export type ParticlePreset = "stomp" | "explosion" | "fire";
export const PARTICLE_PRESETS: ParticlePreset[] = ["stomp", "explosion", "fire"];

export const PRESET_EFFECTS = {
  stomp: ["particle-stomp-dust#stomp_dust", "particle-stomp-dust#stomp_debris"],
  explosion: [
    "particle-explosion#explosion_fire",
    "particle-explosion#explosion_sparks",
    "particle-explosion#explosion_smoke",
  ],
  fire: ["particle-explosion#explosion_fire"],
} as const satisfies Record<ParticlePreset, readonly string[]>;

export type EffectRef = (typeof PRESET_EFFECTS)[ParticlePreset][number];

export interface EffectMeta {
  type: ParticleType;
  color: readonly number[];
}

/** 单表：每个 effect ref 的类型与主色（爆炸火团橙红、火花亮黄、烟灰、踩踏尘灰/棕碎块）。 */
export const EFFECT_META: Record<EffectRef, EffectMeta> = {
  "particle-stomp-dust#stomp_dust": { type: "smoke", color: [0.72, 0.68, 0.62, 0.55] },
  "particle-stomp-dust#stomp_debris": { type: "debris", color: [0.56, 0.53, 0.47] },
  "particle-explosion#explosion_fire": { type: "smoke", color: [1, 0.42, 0.12, 0.92] },
  "particle-explosion#explosion_sparks": { type: "spark", color: [1, 0.85, 0.45, 1] },
  "particle-explosion#explosion_smoke": { type: "smoke", color: [0.35, 0.33, 0.32, 0.6] },
};

export function effectMetaOf(ref: string): EffectMeta | null {
  return Object.prototype.hasOwnProperty.call(EFFECT_META, ref)
    ? EFFECT_META[ref as EffectRef]
    : null;
}

export const PRESET_SEED_BASE = 20261217;

function rand(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}

function clampToSpec(type: ParticleType, field: string, value: number): number {
  const spec = PARAM_SPECS[type][field];
  if (!spec) return value;
  // branch-justification: PARAM_SPECS 字段类型（int/number/range/enum/color）与粒子类型（smoke/spark/debris）是移植的 schema 字面量，无法配置化
  if (spec.kind === "int" || spec.kind === "number") {
    return Math.min(spec.max, Math.max(spec.min, value));
  }
  // branch-justification: PARAM_SPECS 字段类型（int/number/range/enum/color）与粒子类型（smoke/spark/debris）是移植的 schema 字面量，无法配置化
  if (spec.kind === "range") {
    return Math.min(spec.max, Math.max(spec.min, value));
  }
  return value;
}

function randomRange(
  rng: () => number,
  type: ParticleType,
  field: string,
  minLo: number,
  minHi: number,
  maxLo: number,
  maxHi: number,
  scale: number,
): { min: number; max: number } {
  const spec = PARAM_SPECS[type][field];
  // branch-justification: PARAM_SPECS 字段类型（int/number/range/enum/color）与粒子类型（smoke/spark/debris）是移植的 schema 字面量，无法配置化
  const rangeMax = spec && spec.kind === "range" ? spec.max : 100;
  let min = rand(rng, minLo, minHi) * scale;
  let max = rand(rng, maxLo, maxHi) * scale;
  min = clampToSpec(type, field, min);
  max = clampToSpec(type, field, max);
  if (max <= min) {
    max = Math.min(rangeMax, min + Math.max(0.01, min * 0.2));
    if (max <= min) min = Math.max(0, max - 0.01);
  }
  return { min, max };
}

function jitterColor(rng: () => number, base: readonly number[], len: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < len; i += 1) {
    const b = i < base.length ? base[i] : 0;
    if (i === 3) {
      out.push(Math.min(1, Math.max(0, b)));
    } else {
      const jitter = (rng() * 2 - 1) * 0.08;
      out.push(Math.min(1, Math.max(0, b + jitter)));
    }
  }
  return out;
}

export function randomParamsForType(
  type: ParticleType,
  rng: () => number,
  scale: number,
  colorBase: readonly number[],
): Record<string, unknown> {
  // branch-justification: ①PARAM_SPECS 的粒子种类联合类型（smoke/spark/debris）收窄分支，逐字照 particle-3d schema ②粒子类型是冻结 schema 字面量，无法配置化
  if (type === "smoke") {
    const burst = clampToSpec(type, "burst", Math.floor(rand(rng, 60, 401)));
    const rate = clampToSpec(type, "rate", rand(rng, 100, 1200));
    const duration = clampToSpec(type, "duration", rand(rng, 0.1, 1.2));
    const lifetime = randomRange(rng, type, "lifetime", 0.3, 1.2, 0.8, 2.6, 1);
    const radius = clampToSpec(type, "radius", rand(rng, 0.5, 3.5) * scale);
    const innerRadius = clampToSpec(type, "innerRadius", rand(rng, 0, radius * 0.5));
    const speed = randomRange(rng, type, "speed", 0.4, 1.5, 2.0, 5.0, 1);
    const size = randomRange(rng, type, "size", 0.3, 0.9, 0.8, 2.2, scale);
    const shape = rng() < 0.5 ? "ring" : "sphere";
    const color = jitterColor(rng, colorBase, 4);
    return { burst, rate, duration, lifetime, radius, innerRadius, speed, size, shape, color };
  }
  // branch-justification: PARAM_SPECS 字段类型（int/number/range/enum/color）与粒子类型（smoke/spark/debris）是移植的 schema 字面量，无法配置化
  if (type === "spark") {
    const burst = clampToSpec(type, "burst", Math.floor(rand(rng, 60, 261)));
    const rate = 0;
    const duration = clampToSpec(type, "duration", rand(rng, 0.05, 0.3));
    const lifetime = randomRange(rng, type, "lifetime", 0.25, 0.6, 0.6, 1.4, 1);
    const radius = clampToSpec(type, "radius", rand(rng, 0.1, 0.6) * scale);
    const speed = randomRange(rng, type, "speed", 4, 10, 10, 22, 1);
    const size = randomRange(rng, type, "size", 0.04, 0.1, 0.08, 0.2, scale);
    const gravity = clampToSpec(type, "gravity", rand(rng, -14, -6));
    const color = jitterColor(rng, colorBase, 4);
    return { burst, rate, duration, lifetime, radius, speed, size, gravity, color };
  }
  const burst = clampToSpec(type, "burst", Math.floor(rand(rng, 30, 161)));
  const rate = 0;
  const duration = clampToSpec(type, "duration", rand(rng, 0.05, 0.25));
  const lifetime = randomRange(rng, type, "lifetime", 0.8, 1.4, 1.2, 2.4, 1);
  const radius = clampToSpec(type, "radius", rand(rng, 0.8, 2.6) * scale);
  const innerRadius = clampToSpec(type, "innerRadius", rand(rng, 0, radius * 0.4));
  const speed = randomRange(rng, type, "speed", 1.5, 4, 4, 9, 1);
  const size = randomRange(rng, type, "size", 0.05, 0.15, 0.12, 0.35, scale);
  const shape = rng() < 0.5 ? "box" : "tetrahedron";
  const color = jitterColor(rng, colorBase, 3);
  return { burst, rate, duration, lifetime, radius, innerRadius, speed, size, shape, color };
}

export interface RolledEffect {
  ref: EffectRef;
  type: ParticleType;
  params: Record<string, unknown>;
  seed: number;
}

export interface ParticleRoll {
  step: number;
  preset: ParticlePreset;
  seed: number;
  effectRefs: EffectRef[];
  effects: RolledEffect[];
}

/** 给定 ref 列表构造 effect 参数；任一 ref 不在 EFFECT_META → 返回 null（调用方计 dropped，不入队）。 */
export function buildEffects(
  refs: readonly string[],
  step: number,
  particleScale: number,
  seedBase: number,
): RolledEffect[] | null {
  const effects: RolledEffect[] = [];
  for (let effectIndex = 0; effectIndex < refs.length; effectIndex += 1) {
    const ref = refs[effectIndex];
    const meta = effectMetaOf(ref);
    if (!meta) return null;
    const rng = mulberry32(mix32(seedBase, step, effectIndex));
    effects.push({
      ref: ref as EffectRef,
      type: meta.type,
      params: randomParamsForType(meta.type, rng, particleScale, meta.color),
      seed: mix32(seedBase, step, effectIndex, 0x7f),
    });
  }
  return effects;
}

export function roll(
  stepCounter: number,
  particleScale = 1,
  seedBase = PRESET_SEED_BASE,
): ParticleRoll | null {
  const step = Math.max(0, Math.floor(stepCounter));
  const presetRng = mulberry32(mix32(seedBase, step));
  const preset = PARTICLE_PRESETS[Math.min(2, Math.floor(presetRng() * 3))];
  const effectRefs = PRESET_EFFECTS[preset];
  const effects = buildEffects(effectRefs, step, particleScale, seedBase);
  if (!effects) return null;
  let seed = 0;
  for (let i = 0; i < effectRefs.length; i += 1) seed = seed || mix32(seedBase, step, i);
  return { step, preset, seed, effectRefs: [...effectRefs], effects };
}

export function validateParams(type: ParticleType, params: Record<string, unknown>): boolean {
  return validateParamsWithSpecs(PARAM_SPECS[type], params);
}
