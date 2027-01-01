import {
  PARAM_SPECS,
  PARTICLE_TYPES,
 EFFECT_FIELDS,
  DEFAULT_MAX_PARTICLES,
  MAX_PARTICLES,
  DEFAULT_SEED,
  MAX_SEED,
  isParticleType,
  cloneDefaultValue,
} from "../core/schema";
import type {
  CompiledPhase,
  EffectDef,
  EffectParams,
  LoadResult,
  ParamFieldSpec,
  ParticleModDef,
  ParticleType,
  SkillModDef,
  ValidationIssue,
} from "../core/schema";

export type {
  CompiledPhase,
  EffectDef,
  EffectParams,
  LoadResult,
  ParamFieldSpec,
  ParticleModDef,
  ParticleType,
  SkillModDef,
  ValidationIssue,
} from "../core/schema";

export interface ModRegistry {
  particleMods: Map<string, ParticleModDef>;
  skills: Map<string, SkillModDef>;
  errors: ValidationIssue[];
}

export interface ModSource {
  readText(relPath: string): Promise<string>;
}

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const PHASE_NAME_RE = /^[a-zA-Z0-9_-]+$/;
const EFFECT_ID_RE = /^[a-zA-Z0-9_-]+$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isString(v: unknown): v is string {
  return typeof v === "string";
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function describe(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  const t = typeof v;
  if (t === "string") return `"${String(v)}"`;
  return String(v);
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function failPath(source: string, path: string): string {
  return path ? `${source} @ ${path}` : source;
}

function pushIssue(
  errors: ValidationIssue[],
  code: string,
  path: string,
  source: string,
  detail: string,
): void {
  errors.push({ code, path, message: `${failPath(source, path)}: ${detail}` });
}

function validateParamValue(
  fieldName: string,
  spec: ParamFieldSpec,
  value: unknown,
  fieldPath: string,
  source: string,
  errors: ValidationIssue[],
): unknown {
  switch (spec.kind) {
    case "int": {
      if (typeof value !== "number") {
        pushIssue(errors, "E_INVALID_TYPE", fieldPath, source, `字段 "${fieldName}" 期望 number，实际为 ${describe(value)}`);
        return spec.defaultValue;
      }
      if (!Number.isFinite(value) || !Number.isInteger(value)) {
        pushIssue(errors, "E_NOT_INTEGER", fieldPath, source, `字段 "${fieldName}" 必须是整数，实际为 ${String(value)}`);
        return value;
      }
      if (value < spec.min || value > spec.max) {
        pushIssue(errors, "E_OUT_OF_RANGE", fieldPath, source, `${fieldName}=${value} 超出范围 [${spec.min}, ${spec.max}]`);
      }
      return value;
    }
    case "number": {
      if (!isFiniteNumber(value)) {
        pushIssue(errors, "E_INVALID_TYPE", fieldPath, source, `字段 "${fieldName}" 期望 number，实际为 ${describe(value)}`);
        return spec.defaultValue;
      }
      if (value < spec.min || value > spec.max) {
        pushIssue(errors, "E_OUT_OF_RANGE", fieldPath, source, `${fieldName}=${value} 超出范围 [${spec.min}, ${spec.max}]`);
      }
      return value;
    }
    case "range": {
      if (!isPlainObject(value)) {
        pushIssue(errors, "E_INVALID_TYPE", fieldPath, source, `字段 "${fieldName}" 期望 object，实际为 ${describe(value)}`);
        return { min: spec.defaultValue.min, max: spec.defaultValue.max };
      }
      const readEndpoint = (key: "min" | "max"): number | null => {
        const subPath = `${fieldPath}.${key}`;
        if (!(key in value) || value[key] === undefined) {
          pushIssue(errors, "E_MISSING_FIELD", subPath, source, `缺少必填字段 "${key}"`);
          return null;
        }
        const raw = value[key];
        if (!isFiniteNumber(raw)) {
          pushIssue(errors, "E_INVALID_TYPE", subPath, source, `字段 "${fieldName}.${key}" 期望 number，实际为 ${describe(raw)}`);
          return null;
        }
        if (key === "min") {
          const tooLow = spec.exclusiveMin ? raw <= spec.min : raw < spec.min;
          if (tooLow || raw > spec.max) {
            const rangeText = spec.exclusiveMin ? `(${spec.min}, ${spec.max}]` : `[${spec.min}, ${spec.max}]`;
            pushIssue(errors, "E_OUT_OF_RANGE", subPath, source, `${fieldName}.${key}=${raw} 超出范围 ${rangeText}`);
          }
        } else if (raw < spec.min || raw > spec.max) {
          pushIssue(errors, "E_OUT_OF_RANGE", subPath, source, `${fieldName}.${key}=${raw} 超出范围 [${spec.min}, ${spec.max}]`);
        }
        return raw;
      };
      const minVal = readEndpoint("min");
      const maxVal = readEndpoint("max");
      if (minVal !== null && maxVal !== null && minVal > maxVal) {
        pushIssue(errors, "E_RANGE_MIN_GT_MAX", fieldPath, source, `min 不能大于 max（min=${minVal}, max=${maxVal}）`);
      }
      return {
        min: minVal ?? spec.defaultValue.min,
        max: maxVal ?? spec.defaultValue.max,
      };
    }
    case "enum": {
      if (!isString(value)) {
        pushIssue(errors, "E_INVALID_TYPE", fieldPath, source, `字段 "${fieldName}" 期望 string，实际为 ${describe(value)}`);
        return spec.defaultValue;
      }
      if (!spec.values.includes(value)) {
        pushIssue(errors, "E_ENUM", fieldPath, source, `字段 "${fieldName}" 必须是 ${spec.values.join("|")} 之一，实际为 "${value}"`);
        return spec.defaultValue;
      }
      return value;
    }
    case "color": {
      if (!Array.isArray(value)) {
        pushIssue(errors, "E_INVALID_TYPE", fieldPath, source, `字段 "${fieldName}" 期望 array，实际为 ${describe(value)}`);
        return spec.defaultValue.slice();
      }
      if (value.length !== spec.length) {
        pushIssue(
          errors,
          "E_COLOR_LENGTH",
          fieldPath,
          source,
          `color 必须是长度为 ${spec.length} 的 [0,1] 数组，实际长度为 ${value.length}`,
        );
      }
      const out: number[] = [];
      for (let i = 0; i < value.length; i++) {
        const c = value[i];
        if (!isFiniteNumber(c) || c < 0 || c > 1) {
          pushIssue(errors, "E_COLOR_LENGTH", `${fieldPath}[${i}]`, source, `color[${i}]=${String(c)} 超出范围 [0, 1]`);
          out.push(isFiniteNumber(c) ? c : 0);
        } else {
          out.push(c);
        }
      }
      return out;
    }
    default:
      return value;
  }
}

function validateParamsForKind(
  effectType: ParticleType,
  rawParams: Record<string, unknown>,
  basePath: string,
  source: string,
  errors: ValidationIssue[],
): EffectParams {
  const specMap = PARAM_SPECS[effectType];
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(rawParams)) {
    if (!(key in specMap)) {
      const p = `${basePath}.${key}`;
      pushIssue(
        errors,
        "E_UNKNOWN_PARAM",
        p,
        source,
        `未知参数 "${key}"（${effectType} 允许参数: ${Object.keys(specMap).join(", ")}）`,
      );
    }
  }
  for (const key of Object.keys(specMap)) {
    const fieldSpec = specMap[key];
    if (!(key in rawParams) || rawParams[key] === undefined) {
      out[key] = cloneDefaultValue(fieldSpec);
    } else {
      out[key] = validateParamValue(key, fieldSpec, rawParams[key], `${basePath}.${key}`, source, errors);
    }
  }

  let ringKind = false;
  switch (effectType) {
    case "smoke":
    case "debris":
      ringKind = true;
      break;
    default:
      break;
  }
  if (ringKind) {
    const innerExplicit = "innerRadius" in rawParams && rawParams.innerRadius !== undefined;
    switch (effectType) {
      case "smoke":
        if (out.shape === "sphere" && innerExplicit) {
          const p = `${basePath}.innerRadius`;
          pushIssue(errors, "E_PARAM_RELATION", p, source, `innerRadius 仅 shape="ring" 可用（当前 shape="sphere"）`);
        }
        break;
      default:
        break;
    }
    const radiusVal = out.radius;
    const innerVal = out.innerRadius;
    if (isFiniteNumber(radiusVal) && isFiniteNumber(innerVal) && innerVal > radiusVal) {
      const p = `${basePath}.innerRadius`;
      pushIssue(
        errors,
        "E_PARAM_RELATION",
        p,
        source,
        `innerRadius 不能大于 radius（innerRadius=${innerVal}, radius=${radiusVal}）`,
      );
    }
  }
  return out as unknown as EffectParams;
}

let cachedUnionSpecs: Record<string, ParamFieldSpec> | null = null;
function unionParamSpecs(): Record<string, ParamFieldSpec> {
  if (cachedUnionSpecs) return cachedUnionSpecs;
  const out: Record<string, ParamFieldSpec> = {};
  for (const t of PARTICLE_TYPES) {
    for (const key of Object.keys(PARAM_SPECS[t])) {
      if (!(key in out)) out[key] = PARAM_SPECS[t][key];
    }
  }
  cachedUnionSpecs = out;
  return out;
}

function validateParamsWithoutKind(
  rawParams: Record<string, unknown>,
  basePath: string,
  source: string,
  errors: ValidationIssue[],
): void {
  const union = unionParamSpecs();
  for (const key of Object.keys(rawParams)) {
    if (!(key in union)) continue;
    validateParamValue(key, union[key], rawParams[key], `${basePath}.${key}`, source, errors);
  }
}

export function validateEffectSpec(effectId: string, raw: unknown, source: string): LoadResult<EffectDef> {
  const errors: ValidationIssue[] = [];
  const base = `effects.${effectId}`;
  if (!isPlainObject(raw)) {
    pushIssue(errors, "E_INVALID_TYPE", base, source, `字段 "${effectId}" 期望 object，实际为 ${describe(raw)}`);
    return { ok: false, errors };
  }
  for (const key of Object.keys(raw)) {
    if (!(EFFECT_FIELDS as readonly string[]).includes(key)) {
      const p = `${base}.${key}`;
      pushIssue(errors, "E_UNKNOWN_FIELD", p, source, `未知字段 "${key}"（effects.<id> 允许字段: type, params, maxParticles, seed）`);
    }
  }

  let particleType: ParticleType | null = null;
  if (!("type" in raw) || raw.type === undefined) {
    pushIssue(errors, "E_MISSING_FIELD", `${base}.type`, source, `缺少必填字段 "type"`);
  } else if (!isString(raw.type)) {
    pushIssue(errors, "E_INVALID_TYPE", `${base}.type`, source, `字段 "type" 期望 string，实际为 ${describe(raw.type)}`);
  } else if (!isParticleType(raw.type)) {
    pushIssue(
      errors,
      "E_UNKNOWN_PARTICLE_TYPE",
      `${base}.type`,
      source,
      `未知粒子种类 "${raw.type}"（支持: ${PARTICLE_TYPES.join(", ")}）`,
    );
  } else {
    particleType = raw.type;
  }

  let params: EffectParams | null = null;
  if (!("params" in raw) || raw.params === undefined) {
    pushIssue(errors, "E_MISSING_FIELD", `${base}.params`, source, `缺少必填字段 "params"`);
  } else if (!isPlainObject(raw.params)) {
    pushIssue(errors, "E_INVALID_TYPE", `${base}.params`, source, `字段 "params" 期望 object，实际为 ${describe(raw.params)}`);
  } else if (particleType !== null) {
    params = validateParamsForKind(particleType, raw.params, `${base}.params`, source, errors);
  } else {
    validateParamsWithoutKind(raw.params, `${base}.params`, source, errors);
  }

  let maxParticles = DEFAULT_MAX_PARTICLES;
  if ("maxParticles" in raw && raw.maxParticles !== undefined) {
    const v = raw.maxParticles;
    if (!isFiniteNumber(v) || !Number.isInteger(v)) {
      pushIssue(errors, "E_NOT_INTEGER", `${base}.maxParticles`, source, `字段 "maxParticles" 必须是整数，实际为 ${String(v)}`);
    } else if (v < 1 || v > MAX_PARTICLES) {
      pushIssue(errors, "E_OUT_OF_RANGE", `${base}.maxParticles`, source, `maxParticles=${v} 超出范围 [1, ${MAX_PARTICLES}]`);
    } else {
      maxParticles = v;
    }
  }
  let seed = DEFAULT_SEED;
  if ("seed" in raw && raw.seed !== undefined) {
    const v = raw.seed;
    if (!isFiniteNumber(v) || !Number.isInteger(v)) {
      pushIssue(errors, "E_NOT_INTEGER", `${base}.seed`, source, `字段 "seed" 必须是整数，实际为 ${String(v)}`);
    } else if (v < 0 || v > MAX_SEED) {
      pushIssue(errors, "E_OUT_OF_RANGE", `${base}.seed`, source, `seed=${v} 超出范围 [0, ${MAX_SEED}]`);
    } else {
      seed = v;
    }
  }

  if (errors.length > 0 || particleType === null || params === null) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    errors: [],
    value: { type: particleType, params, maxParticles, seed },
  };
}

const PARTICLE_ROOT_FIELDS = ["schemaVersion", "id", "kind", "name", "description", "effects"];
const SKILL_ROOT_FIELDS = ["schemaVersion", "id", "kind", "name", "phases"];

function validateRootCommon(
  raw: Record<string, unknown>,
  source: string,
  allowed: string[],
  errors: ValidationIssue[],
  expectedId: string | undefined,
): void {
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) {
      pushIssue(errors, "E_UNKNOWN_FIELD", key, source, `未知字段 "${key}"（允许字段: ${allowed.join(", ")}）`);
    }
  }
  if (raw.schemaVersion === undefined) {
    pushIssue(errors, "E_MISSING_FIELD", "schemaVersion", source, `缺少必填字段 "schemaVersion"`);
  } else if (!isFiniteNumber(raw.schemaVersion)) {
    pushIssue(errors, "E_INVALID_TYPE", "schemaVersion", source, `字段 "schemaVersion" 期望 number，实际为 ${describe(raw.schemaVersion)}`);
  } else if (raw.schemaVersion !== 1) {
    pushIssue(errors, "E_UNSUPPORTED_SCHEMA", "schemaVersion", source, `仅支持 schemaVersion=1，实际为 ${String(raw.schemaVersion)}`);
  }
  if (raw.id === undefined) {
    pushIssue(errors, "E_MISSING_FIELD", "id", source, `缺少必填字段 "id"`);
  } else if (!isString(raw.id)) {
    pushIssue(errors, "E_INVALID_TYPE", "id", source, `字段 "id" 期望 string，实际为 ${describe(raw.id)}`);
  } else {
    const idVal = raw.id;
    const matchId = ID_RE.test(idVal);
    const matchExpected = expectedId === undefined || idVal === expectedId;
    if (!matchId || !matchExpected) {
      const expectedText = expectedId === undefined ? idVal : expectedId;
      pushIssue(
        errors,
        "E_INVALID_ID",
        "id",
        source,
        `模组 id 必须匹配 ^[a-z0-9][a-z0-9-]*$ 且与 "${expectedText}" 一致，实际为 "${idVal}"`,
      );
    }
  }
  if (raw.name === undefined) {
    pushIssue(errors, "E_MISSING_FIELD", "name", source, `缺少必填字段 "name"`);
  } else if (!isString(raw.name)) {
    pushIssue(errors, "E_INVALID_TYPE", "name", source, `字段 "name" 期望 string，实际为 ${describe(raw.name)}`);
  } else if (raw.name.length === 0) {
    pushIssue(errors, "E_MISSING_FIELD", "name", source, `缺少必填字段 "name"`);
  }
}

export function parseParticleMod(
  input: unknown,
  opts: { source: string; expectedId?: string },
): LoadResult<ParticleModDef> {
  const source = opts.source;
  const errors: ValidationIssue[] = [];
  if (!isPlainObject(input)) {
    return {
      ok: false,
      errors: [{ code: "E_ROOT_NOT_OBJECT", path: "", message: `${source}: 模组根必须是 JSON 对象` }],
    };
  }
  validateRootCommon(input, source, PARTICLE_ROOT_FIELDS, errors, opts.expectedId);

  if (input.kind === undefined) {
    pushIssue(errors, "E_MISSING_FIELD", "kind", source, `缺少必填字段 "kind"`);
  } else if (!isString(input.kind)) {
    pushIssue(errors, "E_INVALID_TYPE", "kind", source, `字段 "kind" 期望 string，实际为 ${describe(input.kind)}`);
  } else {
    switch (input.kind) {
      case "particle":
        break;
      case "skill":
        pushIssue(errors, "E_INVALID_TYPE", "kind", source, `期望 "particle"，实际为 "skill"`);
        break;
      default:
        pushIssue(errors, "E_UNKNOWN_KIND", "kind", source, `未知模组 kind "${input.kind}"（支持: particle, skill）`);
        break;
    }
  }

  if (input.description !== undefined && !isString(input.description)) {
    pushIssue(errors, "E_INVALID_TYPE", "description", source, `字段 "description" 期望 string，实际为 ${describe(input.description)}`);
  }

  const effectsOut: Record<string, EffectDef> = {};
  if (input.effects === undefined) {
    pushIssue(errors, "E_MISSING_FIELD", "effects", source, `缺少必填字段 "effects"`);
  } else if (!isPlainObject(input.effects)) {
    pushIssue(errors, "E_INVALID_TYPE", "effects", source, `字段 "effects" 期望 object，实际为 ${describe(input.effects)}`);
  } else {
    const keys = Object.keys(input.effects);
    if (keys.length === 0) {
      pushIssue(errors, "E_MISSING_FIELD", "effects", source, `缺少必填字段 "effects"`);
    }
    for (const effectId of keys) {
      if (!EFFECT_ID_RE.test(effectId)) {
        pushIssue(errors, "E_INVALID_ID", `effects.${effectId}`, source, `effectId 必须匹配 ^[a-zA-Z0-9_-]+$，实际为 "${effectId}"`);
        continue;
      }
      const res = validateEffectSpec(effectId, input.effects[effectId], source);
      if (!res.ok) {
        for (const e of res.errors) errors.push(e);
      } else {
        effectsOut[effectId] = res.value;
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      schemaVersion: 1,
      id: String(input.id),
      kind: "particle",
      name: String(input.name),
      description: isString(input.description) ? input.description : "",
      effects: effectsOut,
    },
  };
}

export function parseSkillMod(
  input: unknown,
  opts: { source: string; expectedId?: string },
  particleRegistry: Map<string, ParticleModDef>,
): LoadResult<SkillModDef> {
  const source = opts.source;
  const errors: ValidationIssue[] = [];
  if (!isPlainObject(input)) {
    return {
      ok: false,
      errors: [{ code: "E_ROOT_NOT_OBJECT", path: "", message: `${source}: 模组根必须是 JSON 对象` }],
    };
  }
  validateRootCommon(input, source, SKILL_ROOT_FIELDS, errors, opts.expectedId);

  if (input.kind === undefined) {
    pushIssue(errors, "E_MISSING_FIELD", "kind", source, `缺少必填字段 "kind"`);
  } else if (!isString(input.kind)) {
    pushIssue(errors, "E_INVALID_TYPE", "kind", source, `字段 "kind" 期望 string，实际为 ${describe(input.kind)}`);
  } else {
    switch (input.kind) {
      case "skill":
        break;
      case "particle":
        pushIssue(errors, "E_INVALID_TYPE", "kind", source, `期望 "skill"，实际为 "particle"`);
        break;
      default:
        pushIssue(errors, "E_UNKNOWN_KIND", "kind", source, `未知模组 kind "${input.kind}"（支持: particle, skill）`);
        break;
    }
  }

  const phasesOut: CompiledPhase[] = [];
  if (input.phases === undefined) {
    pushIssue(errors, "E_MISSING_FIELD", "phases", source, `缺少必填字段 "phases"`);
  } else if (!Array.isArray(input.phases)) {
    pushIssue(errors, "E_INVALID_TYPE", "phases", source, `字段 "phases" 期望 array，实际为 ${describe(input.phases)}`);
  } else {
    const phases = input.phases;
    if (phases.length < 1 || phases.length > 64) {
      pushIssue(errors, "E_OUT_OF_RANGE", "phases", source, `phases.length=${phases.length} 超出范围 [1, 64]`);
    }
    const seenNames = new Map<string, number>();
    for (let i = 0; i < phases.length; i++) {
      const base = `phases[${i}]`;
      const rawPhase = phases[i];
      if (!isPlainObject(rawPhase)) {
        pushIssue(errors, "E_INVALID_TYPE", base, source, `字段 "phases[${i}]" 期望 object，实际为 ${describe(rawPhase)}`);
        continue;
      }
      for (const key of Object.keys(rawPhase)) {
        if (!["name", "at", "interval", "particle"].includes(key)) {
          pushIssue(errors, "E_UNKNOWN_FIELD", `${base}.${key}`, source, `未知字段 "${key}"（允许字段: name, at, interval, particle）`);
        }
      }
      let phaseName = "";
      if (rawPhase.name === undefined) {
        pushIssue(errors, "E_MISSING_FIELD", `${base}.name`, source, `缺少必填字段 "name"`);
      } else if (!isString(rawPhase.name)) {
        pushIssue(errors, "E_INVALID_TYPE", `${base}.name`, source, `字段 "name" 期望 string，实际为 ${describe(rawPhase.name)}`);
      } else if (!PHASE_NAME_RE.test(rawPhase.name)) {
        pushIssue(errors, "E_INVALID_ID", `${base}.name`, source, `phase 名必须匹配 ^[a-zA-Z0-9_-]+$，实际为 "${rawPhase.name}"`);
      } else {
        phaseName = rawPhase.name;
        if (seenNames.has(phaseName)) {
          const first = seenNames.get(phaseName) ?? 0;
          pushIssue(
            errors,
            "E_SKILL_DUPLICATE_PHASE",
            `${base}.name`,
            source,
            `phase 名 "${phaseName}" 重复（首次出现于 phases[${first}]）`,
          );
        } else {
          seenNames.set(phaseName, i);
        }
      }

      let atVal = 0;
      if (rawPhase.at === undefined) {
        pushIssue(errors, "E_MISSING_FIELD", `${base}.at`, source, `缺少必填字段 "at"`);
      } else if (!isFiniteNumber(rawPhase.at)) {
        pushIssue(errors, "E_INVALID_TYPE", `${base}.at`, source, `字段 "at" 期望 number，实际为 ${describe(rawPhase.at)}`);
      } else {
        atVal = rawPhase.at;
        if (atVal < 0 || atVal > 3600) {
          pushIssue(errors, "E_OUT_OF_RANGE", `${base}.at`, source, `at=${atVal} 超出范围 [0, 3600]`);
        }
      }

      let intervalVal: number | undefined;
      if (rawPhase.interval !== undefined) {
        if (!isFiniteNumber(rawPhase.interval)) {
          pushIssue(errors, "E_INVALID_TYPE", `${base}.interval`, source, `字段 "interval" 期望 number，实际为 ${describe(rawPhase.interval)}`);
        } else {
          intervalVal = rawPhase.interval;
          if (intervalVal <= 0 || intervalVal > 3600) {
            pushIssue(errors, "E_OUT_OF_RANGE", `${base}.interval`, source, `interval=${intervalVal} 超出范围 (0, 3600]`);
          }
        }
      }

      let effectRef = "";
      let effectModId = "";
      let effectId = "";
      let resolvedEffect: EffectDef | null = null;
      let position: [number, number, number] = [0, 0, 0];
      let rotationY = 0;
      let seedVal: number | undefined;
      const paramsOut: Record<string, unknown> = {};

      const particleBase = `${base}.particle`;
      if (rawPhase.particle === undefined) {
        pushIssue(errors, "E_MISSING_FIELD", particleBase, source, `缺少必填字段 "particle"`);
      } else if (!isPlainObject(rawPhase.particle)) {
        pushIssue(errors, "E_INVALID_TYPE", particleBase, source, `字段 "particle" 期望 object，实际为 ${describe(rawPhase.particle)}`);
      } else {
        const particle = rawPhase.particle;
        for (const key of Object.keys(particle)) {
          if (!["effect", "position", "rotationY", "seed", "params"].includes(key)) {
            pushIssue(errors, "E_UNKNOWN_FIELD", `${particleBase}.${key}`, source, `未知字段 "${key}"（允许字段: effect, position, rotationY, seed, params）`);
          }
        }
        if (particle.effect === undefined) {
          pushIssue(errors, "E_MISSING_FIELD", `${particleBase}.effect`, source, `缺少必填字段 "effect"`);
        } else if (!isString(particle.effect)) {
          pushIssue(errors, "E_INVALID_TYPE", `${particleBase}.effect`, source, `字段 "effect" 期望 string，实际为 ${describe(particle.effect)}`);
        } else {
          const rawRef = particle.effect;
          const hashIdx = rawRef.indexOf("#");
          const validFormat = hashIdx > 0 && hashIdx < rawRef.length - 1;
          if (!validFormat) {
            pushIssue(
              errors,
              "E_SKILL_EFFECT_FORMAT",
              `${particleBase}.effect`,
              source,
              `effect 引用格式必须是 "<particleModId>#<effectId>"，实际为 "${rawRef}"`,
            );
          } else {
            effectRef = rawRef;
            effectModId = rawRef.slice(0, hashIdx);
            effectId = rawRef.slice(hashIdx + 1);
            const mod = particleRegistry.get(effectModId);
            if (!mod) {
              pushIssue(
                errors,
                "E_SKILL_EFFECT_UNRESOLVED",
                `${particleBase}.effect`,
                source,
                `引用的粒子模组 "${effectModId}" 不存在（已加载: ${Array.from(particleRegistry.keys()).join(", ")}）`,
              );
            } else if (!(effectId in mod.effects)) {
              pushIssue(
                errors,
                "E_SKILL_EFFECT_UNRESOLVED",
                `${particleBase}.effect`,
                source,
                `粒子模组 "${effectModId}" 中不存在 effect "${effectId}"（可用: ${Object.keys(mod.effects).join(", ")}）`,
              );
            } else {
              resolvedEffect = mod.effects[effectId];
            }
          }
        }
        if (particle.position !== undefined) {
          const posRaw = particle.position;
          if (
            !Array.isArray(posRaw) ||
            posRaw.length !== 3 ||
            !posRaw.every((v) => isFiniteNumber(v))
          ) {
            pushIssue(errors, "E_INVALID_TYPE", `${particleBase}.position`, source, `字段 "position" 期望长度为 3 的 number 数组，实际为 ${describe(posRaw)}`);
          } else {
            position = [posRaw[0] as number, posRaw[1] as number, posRaw[2] as number];
          }
        }
        if (particle.rotationY !== undefined) {
          if (!isFiniteNumber(particle.rotationY)) {
            pushIssue(errors, "E_INVALID_TYPE", `${particleBase}.rotationY`, source, `字段 "rotationY" 期望 number，实际为 ${describe(particle.rotationY)}`);
          } else {
            rotationY = particle.rotationY;
          }
        }
        if (particle.seed !== undefined) {
          const sv = particle.seed;
          if (!isFiniteNumber(sv) || !Number.isInteger(sv)) {
            pushIssue(errors, "E_NOT_INTEGER", `${particleBase}.seed`, source, `字段 "seed" 必须是整数，实际为 ${String(sv)}`);
          } else if (sv < 0 || sv > MAX_SEED) {
            pushIssue(errors, "E_OUT_OF_RANGE", `${particleBase}.seed`, source, `seed=${sv} 超出范围 [0, ${MAX_SEED}]`);
          } else {
            seedVal = sv;
          }
        }
        if (particle.params !== undefined) {
          if (!isPlainObject(particle.params)) {
            pushIssue(errors, "E_INVALID_TYPE", `${particleBase}.params`, source, `字段 "params" 期望 object，实际为 ${describe(particle.params)}`);
          } else {
            const overrideParams = particle.params;
            if (resolvedEffect !== null) {
              const specMap = PARAM_SPECS[resolvedEffect.type];
              for (const key of Object.keys(overrideParams)) {
                const p = `${particleBase}.params.${key}`;
                if (!(key in specMap)) {
                  pushIssue(
                    errors,
                    "E_SKILL_PARAM_UNKNOWN_FIELD",
                    p,
                    source,
                    `引用 effect "${effectModId}#${effectId}" 的种类 "${resolvedEffect.type}" 没有参数 "${key}"（可用: ${Object.keys(specMap).join(", ")}）`,
                  );
                } else {
                  paramsOut[key] = validateParamValue(key, specMap[key], overrideParams[key], p, source, errors);
                }
              }
            } else {
              for (const key of Object.keys(overrideParams)) paramsOut[key] = overrideParams[key];
            }
          }
        }
      }

      phasesOut.push({
        name: phaseName,
        at: atVal,
        interval: intervalVal,
        effectRef,
        effectModId,
        effectId,
        position,
        rotationY,
        seed: seedVal,
        params: paramsOut,
      });
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      schemaVersion: 1,
      id: String(input.id),
      kind: "skill",
      name: String(input.name),
      phases: phasesOut,
    },
  };
}

interface ManifestEntry {
  id: string;
  kind: "particle" | "skill";
  path: string;
}

function parseManifest(
  raw: unknown,
  errors: ValidationIssue[],
): ManifestEntry[] | null {
  const source = "manifest.json";
  if (!isPlainObject(raw)) {
    pushIssue(errors, "E_MANIFEST_INVALID", "", source, `manifest 根必须是 JSON 对象`);
    return null;
  }
  if (raw.schemaVersion !== 1) {
    pushIssue(errors, "E_UNSUPPORTED_SCHEMA", "schemaVersion", source, `仅支持 schemaVersion=1，实际为 ${String(raw.schemaVersion)}`);
  }
  if (!Array.isArray(raw.mods)) {
    pushIssue(errors, "E_MANIFEST_INVALID", "mods", source, `manifest 缺少 mods 数组`);
    return null;
  }
  const entries: ManifestEntry[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.mods.length; i++) {
    const item = raw.mods[i];
    const base = `mods[${i}]`;
    if (!isPlainObject(item)) {
      pushIssue(errors, "E_MANIFEST_INVALID", base, source, `manifest 条目必须是对象`);
      continue;
    }
    let ok = true;
    if (!isString(item.id) || !ID_RE.test(item.id)) {
      pushIssue(errors, "E_MANIFEST_INVALID", `${base}.id`, source, `manifest 条目 id 非法: ${describe(item.id)}`);
      ok = false;
    }
    if (!isString(item.path) || item.path.length === 0) {
      pushIssue(errors, "E_MANIFEST_INVALID", `${base}.path`, source, `manifest 条目 path 非法: ${describe(item.path)}`);
      ok = false;
    }
    let entryKind: "particle" | "skill" | null = null;
    if (!isString(item.kind)) {
      pushIssue(errors, "E_MANIFEST_INVALID", `${base}.kind`, source, `manifest 条目 kind 非法: ${describe(item.kind)}`);
      ok = false;
    } else {
      switch (item.kind) {
        case "particle":
          entryKind = "particle";
          break;
        case "skill":
          entryKind = "skill";
          break;
        default:
          pushIssue(errors, "E_MANIFEST_INVALID", `${base}.kind`, source, `manifest 条目未知 kind "${item.kind}"（支持: particle, skill）`);
          ok = false;
          break;
      }
    }
    if (!ok || entryKind === null || !isString(item.id) || !isString(item.path)) continue;
    if (seen.has(item.id)) {
      pushIssue(errors, "E_MANIFEST_INVALID", `${base}.id`, source, `manifest 条目 id "${item.id}" 重复`);
      continue;
    }
    seen.add(item.id);
    entries.push({ id: item.id, kind: entryKind, path: item.path });
  }
  return entries;
}

export async function loadMods(
  source: ModSource,
): Promise<{ registry: ModRegistry; errors: ValidationIssue[] }> {
  const errors: ValidationIssue[] = [];
  const registry: ModRegistry = {
    particleMods: new Map<string, ParticleModDef>(),
    skills: new Map<string, SkillModDef>(),
    errors,
  };
  let manifestRaw: unknown;
  try {
    const text = await source.readText("manifest.json");
    manifestRaw = JSON.parse(text);
  } catch (err) {
    pushIssue(errors, "E_MOD_READ_FAILED", "", "manifest.json", `读取或解析失败: ${errorMessage(err)}`);
    return { registry, errors };
  }
  const entries = parseManifest(manifestRaw, errors);
  if (entries === null) return { registry, errors };

  interface RawEntry {
    entry: ManifestEntry;
    raw: unknown;
  }
  const particleRaw: RawEntry[] = [];
  const skillRaw: RawEntry[] = [];
  for (const entry of entries) {
    let text: string;
    try {
      text = await source.readText(entry.path);
    } catch (err) {
      pushIssue(errors, "E_MOD_READ_FAILED", "", entry.path, `读取或解析失败: ${errorMessage(err)}`);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      pushIssue(errors, "E_MOD_READ_FAILED", "", entry.path, `读取或解析失败: ${errorMessage(err)}`);
      continue;
    }
    switch (entry.kind) {
      case "particle":
        particleRaw.push({ entry, raw: parsed });
        break;
      case "skill":
        skillRaw.push({ entry, raw: parsed });
        break;
      default:
        break;
    }
  }

  for (const item of particleRaw) {
    const res = parseParticleMod(item.raw, { source: item.entry.path });
    if (!res.ok) {
      for (const e of res.errors) errors.push(e);
      continue;
    }
    if (res.value.id !== item.entry.id) {
      pushIssue(
        errors,
        "E_MANIFEST_INVALID",
        "id",
        item.entry.path,
        `manifest 条目 "${item.entry.id}" 的模组 id 与文件内 id "${res.value.id}" 不一致`,
      );
      continue;
    }
    if (registry.particleMods.has(res.value.id)) {
      pushIssue(errors, "E_MANIFEST_INVALID", "id", item.entry.path, `manifest 条目 id "${res.value.id}" 重复`);
      continue;
    }
    registry.particleMods.set(res.value.id, res.value);
  }

  for (const item of skillRaw) {
    const res = parseSkillMod(
      item.raw,
      { source: item.entry.path },
      registry.particleMods,
    );
    if (!res.ok) {
      for (const e of res.errors) errors.push(e);
      continue;
    }
    if (res.value.id !== item.entry.id) {
      pushIssue(
        errors,
        "E_MANIFEST_INVALID",
        "id",
        item.entry.path,
        `manifest 条目 "${item.entry.id}" 的模组 id 与文件内 id "${res.value.id}" 不一致`,
      );
      continue;
    }
    if (registry.skills.has(res.value.id)) {
      pushIssue(errors, "E_MANIFEST_INVALID", "id", item.entry.path, `manifest 条目 id "${res.value.id}" 重复`);
      continue;
    }
    registry.skills.set(res.value.id, res.value);
  }

  return { registry, errors };
}
