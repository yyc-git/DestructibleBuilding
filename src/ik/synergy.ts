import { clamp, smoothstep } from "./math";
import { DEFAULTS } from "./params";
import { ORACLE_WALK_KEYS } from "./oracle-tables";
import type { KeyTable } from "./tables";

export const SYNERGY_MAX_CHANNELS = 48;

export const SYNERGY_BONE = {
  ROOT: 0,
  HIPS: 1,
  SPINE: 2,
  UPPER_BODY2: 3,
  NECK: 4,
  HEAD: 5,
  SHOULDER_L: 6,
  SHOULDER_R: 7,
  UPPER_ARM_L: 8,
  UPPER_ARM_R: 9,
  FOREARM_L: 10,
  FOREARM_R: 11,
  HAND_L: 12,
  HAND_R: 13,
} as const;

export const SYNERGY_CURVE = {
  SINE: 0,
  COSINE: 1,
  SINE2: 2,
  COSINE2: 3,
  CONST: 4,
  ENVELOPE: 5,
  IMPACT: 6,
  KEYS: 7,
} as const;

export const SYNERGY_GATE = {
  ONE: 0,
  AMOUNT: 1,
  WEIGHT: 2,
  IMPACT: 3,
  TARGET_X: 4,
  TARGET_Y: 5,
  TARGET_Z: 6,
  SPEED: 7,
  CONTACT: 8,
  SWING: 9,
  SWING_OPP: 10,
} as const;

export interface SynergyDrivers {
  phase: number;
  amount: number;
  swing: number;
  targetDx: number;
  targetDy: number;
  targetDz: number;
  speed: number;
  impactAge: number;
  impactAmp: number;
  contact: number;
}

export interface SynergyTerm {
  bone: number;
  axis: 0 | 1 | 2;
  curve: number;
  amp: number;
  bias: number;
  phaseOffset: number;
  lag: number;
  gate: number;
  gateSign: number;
  pair?: 0 | 1;
  mirror?: 1 | -1;
  harmonic?: number;
  harmonicPhase?: number;
  window?: readonly [number, number, number, number];
  decay?: number;
  unit?: 0 | 1;
  keys?: Float32Array;
  keysCyclic?: 0 | 1;
}

export interface SynergyRecipe {
  id: string;
  terms: readonly SynergyTerm[];
}

export interface SynergyOutput {
  count: number;
  bone: Uint8Array;
  axis: Uint8Array;
  value: Float32Array;
  rootX: number;
  rootY: number;
  rootZ: number;
  weight: number;
}

export function createSynergyOutput(): SynergyOutput {
  return {
    count: 0,
    bone: new Uint8Array(SYNERGY_MAX_CHANNELS),
    axis: new Uint8Array(SYNERGY_MAX_CHANNELS),
    value: new Float32Array(SYNERGY_MAX_CHANNELS),
    rootX: 0,
    rootY: 0,
    rootZ: 0,
    weight: 0,
  };
}

function evalGate(gate: number, d: SynergyDrivers): number {
  if (gate === SYNERGY_GATE.AMOUNT) return d.amount;
  if (gate === SYNERGY_GATE.WEIGHT) return smoothstep(d.amount, 0.02, 0.18);
  if (gate === SYNERGY_GATE.IMPACT) return d.impactAge >= 0 ? 1 : 0;
  if (gate === SYNERGY_GATE.TARGET_X) return d.targetDx;
  if (gate === SYNERGY_GATE.TARGET_Y) return d.targetDy;
  if (gate === SYNERGY_GATE.TARGET_Z) return d.targetDz;
  if (gate === SYNERGY_GATE.SPEED) return clamp(d.speed, 0, 1);
  if (gate === SYNERGY_GATE.CONTACT) return d.contact;
  if (gate === SYNERGY_GATE.SWING) return d.swing;
  if (gate === SYNERGY_GATE.SWING_OPP) return -d.swing;
  return 1;
}

function evalCurve(curve: number, p: number, term: SynergyTerm, d: SynergyDrivers): number {
  const tau = Math.PI * 2;
  if (curve === SYNERGY_CURVE.SINE) {
    const h = term.harmonic ?? 0;
    const hp = term.harmonicPhase ?? 0;
    return Math.sin(tau * p) + (h !== 0 ? h * Math.sin(2 * tau * p + hp) : 0);
  }
  if (curve === SYNERGY_CURVE.COSINE) {
    const h = term.harmonic ?? 0;
    const hp = term.harmonicPhase ?? 0;
    return Math.cos(tau * p) + (h !== 0 ? h * Math.cos(2 * tau * p + hp) : 0);
  }
  if (curve === SYNERGY_CURVE.SINE2) {
    const h = term.harmonic ?? 0;
    const hp = term.harmonicPhase ?? 0;
    return Math.sin(2 * tau * p) + (h !== 0 ? h * Math.sin(4 * tau * p + hp) : 0);
  }
  if (curve === SYNERGY_CURVE.COSINE2) {
    const h = term.harmonic ?? 0;
    const hp = term.harmonicPhase ?? 0;
    return Math.cos(2 * tau * p) + (h !== 0 ? h * Math.cos(4 * tau * p + hp) : 0);
  }
  if (curve === SYNERGY_CURVE.CONST) return 1;
  if (curve === SYNERGY_CURVE.ENVELOPE) {
    const w = term.window;
    if (!w) return 1;
    return smoothstep(p, w[0], w[1]) * (1 - smoothstep(p, w[2], w[3]));
  }
  if (curve === SYNERGY_CURVE.IMPACT) {
    if (d.impactAge < 0 || d.impactAmp <= 0) return 0;
    // IMPACT decay is a rate /s; default time constant 0.12s -> 1/0.12 ≈ 8.333/s.
    const rawDecay = term.decay === undefined ? 1 / 0.12 : term.decay;
    const decay = Number.isFinite(rawDecay) ? Math.max(0, rawDecay) : 1 / 0.12;
    const exp = Math.exp(-d.impactAge * decay);
    return Number.isFinite(exp) ? d.impactAmp * exp : 0;
  }
  if (curve === SYNERGY_CURVE.KEYS) {
    const keys = term.keys;
    if (!keys || keys.length === 0) return 0;
    const n = keys.length;
    if (term.keysCyclic === 1) {
      const pp = p - Math.floor(p);
      const x = pp * n;
      const fl = Math.floor(x);
      const i1 = ((fl % n) + n) % n;
      const i0 = (i1 - 1 + n) % n;
      const i2 = (i1 + 1) % n;
      const i3 = (i2 + 1) % n;
      const f = x - fl;
      const p0 = keys[i0];
      const p1 = keys[i1];
      const p2 = keys[i2];
      const p3 = keys[i3];
      return (
        0.5 *
        (2 * p1 +
          (-p0 + p2) * f +
          (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f +
          (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f)
      );
    }
    const pc = clamp(p, 0, 1);
    const x = pc * (n - 1);
    const i1 = Math.min(n - 1, Math.floor(x));
    const f = x - i1;
    const i0 = i1 > 0 ? i1 - 1 : i1;
    const i2 = i1 < n - 1 ? i1 + 1 : i1;
    const i3 = i1 + 2 <= n - 1 ? i1 + 2 : i2;
    const p0 = keys[i0];
    const p1 = keys[i1];
    const p2 = keys[i2];
    const p3 = keys[i3];
    return (
      0.5 *
      (2 * p1 +
        (-p0 + p2) * f +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f +
        (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f)
    );
  }
  return 0;
}

export function fillSynergy(out: SynergyOutput, recipe: SynergyRecipe, d: SynergyDrivers): void {
  // Finite-input normalization: non-finite drivers fall back to safe values
  // (amount -> 0 => weight 0; impactAge -> -1 => no impact; decay guarded in evalCurve).
  d.phase = Number.isFinite(d.phase) ? d.phase : 0;
  d.amount = Number.isFinite(d.amount) ? d.amount : 0;
  d.swing = Number.isFinite(d.swing) ? d.swing : 0;
  d.targetDx = Number.isFinite(d.targetDx) ? d.targetDx : 0;
  d.targetDy = Number.isFinite(d.targetDy) ? d.targetDy : 0;
  d.targetDz = Number.isFinite(d.targetDz) ? d.targetDz : 0;
  d.speed = Number.isFinite(d.speed) ? d.speed : 0;
  d.impactAge = Number.isFinite(d.impactAge) ? d.impactAge : -1;
  d.impactAmp = Number.isFinite(d.impactAmp) ? d.impactAmp : 0;
  d.contact = Number.isFinite(d.contact) ? d.contact : 0;
  const max = SYNERGY_MAX_CHANNELS;
  let count = 0;
  for (let i = 0; i < max; i += 1) {
    out.bone[i] = 0;
    out.axis[i] = 0;
    out.value[i] = 0;
  }
  out.rootX = 0;
  out.rootY = 0;
  out.rootZ = 0;
  out.weight = clamp(d.amount, 0, 1);
  if (out.weight <= 0) {
    out.count = 0;
    return;
  }

  const terms = recipe.terms;
  for (let t = 0; t < terms.length; t += 1) {
    const term = terms[t];
    const pRaw = d.phase - term.lag + term.phaseOffset;
    const p = Number.isFinite(pRaw) ? pRaw : 0;
    const gateVal = evalGate(term.gate, d) * term.gateSign;
    const raw = evalCurve(term.curve, p, term, d);
    const vRaw = (term.bias + term.amp * raw) * gateVal;
    const value = Number.isFinite(vRaw) ? vRaw : 0;

    if (term.bone === SYNERGY_BONE.ROOT) {
      if (term.axis === 0) out.rootX += value;
      else if (term.axis === 1) out.rootY += value;
      else out.rootZ += value;
      continue;
    }

    const mirror = term.mirror === undefined ? 1 : term.mirror;
    for (let k = 0; k < (term.pair === 1 ? 2 : 1); k += 1) {
      const bone = term.bone + k;
      const v = k === 0 ? value : value * mirror;
      let found = -1;
      for (let i = 0; i < count; i += 1) {
        if (out.bone[i] === bone && out.axis[i] === term.axis) {
          found = i;
          break;
        }
      }
      if (found >= 0) {
        out.value[found] += v;
      } else if (count < max) {
        out.bone[count] = bone;
        out.axis[count] = term.axis;
        out.value[count] = v;
        count += 1;
      }
    }
  }
  out.count = count;
}

const B = SYNERGY_BONE;
const C = SYNERGY_CURVE;
const G = SYNERGY_GATE;

// WALK_RECIPE: solution §3.1 (B1 §4/§5 migration). All channels phase-locked to gait.phase;
// no state.time free-clock term. Angles in rad; ROOT y in body-height units (glue multiplies state.h).
function keyAxes(
  bone: number,
  gate: number,
  keys: KeyTable,
  name: string,
  cyclic: 0 | 1,
  bias: readonly [number, number, number] = [0, 0, 0],
): SynergyTerm[] {
  const axes = keys[name];
  if (!axes) return [];
  const out: SynergyTerm[] = [];
  for (let axis = 0; axis < 3; axis += 1) {
    out.push({
      bone,
      axis: axis as 0 | 1 | 2,
      curve: C.KEYS,
      amp: 1,
      bias: bias[axis],
      phaseOffset: 0,
      lag: 0,
      gate,
      gateSign: 1,
      keys: axis === 0 ? axes[0] : axis === 1 ? axes[1] : axes[2],
      keysCyclic: cyclic,
    });
  }
  return out;
}

// WALK_RECIPE: table-driven KEYS curves exported offline from L0 oracle walk (scripts/oracle-fit-export.mjs).
// All channels phase-locked to gait.phase; arm biases = -base so arms adapter outputs raw oracle Euler at full amount.
export const WALK_RECIPE: SynergyRecipe = {
  id: "walk",
  terms: [
    ...keyAxes(B.SPINE, G.AMOUNT, ORACLE_WALK_KEYS, "spine", 1),
    ...keyAxes(B.HIPS, G.WEIGHT, ORACLE_WALK_KEYS, "hips", 1),
    ...keyAxes(B.NECK, G.WEIGHT, ORACLE_WALK_KEYS, "neck", 1),
    ...keyAxes(B.HEAD, G.WEIGHT, ORACLE_WALK_KEYS, "head", 1),
    ...keyAxes(B.UPPER_ARM_L, G.AMOUNT, ORACLE_WALK_KEYS, "upperArmL", 1),
    ...keyAxes(B.UPPER_ARM_R, G.AMOUNT, ORACLE_WALK_KEYS, "upperArmR", 1),
    ...keyAxes(B.FOREARM_L, G.AMOUNT, ORACLE_WALK_KEYS, "foreArmL", 1),
    ...keyAxes(B.FOREARM_R, G.AMOUNT, ORACLE_WALK_KEYS, "foreArmR", 1),
    ...keyAxes(B.HAND_L, G.AMOUNT, ORACLE_WALK_KEYS, "handL", 1),
    ...keyAxes(B.HAND_R, G.AMOUNT, ORACLE_WALK_KEYS, "handR", 1),
    {
      bone: B.ROOT, axis: 1, curve: C.COSINE2, amp: DEFAULTS.walkBobAmpH, bias: DEFAULTS.walkBobMeanH,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1, unit: 1,
    },
  ],
};

export type WalkRecipeParams = { [K in keyof typeof DEFAULTS]: number };

function finiteParam(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

// B2/C1 fix: adapters may pass runtime params; sync WALK_RECIPE term fields in place
// (zero allocation) before fillSynergy so params override recipe amplitudes/phases.
// WALK_RECIPE is a module-level singleton: every frame adapters sync it from DEFAULTS/params;
// tests must restore syncWalkRecipe(DEFAULTS) after custom overrides.
// External direct calls fillSynergy(WALK_RECIPE, ...) MUST call syncWalkRecipe(DEFAULTS) (or syncWalkRecipe(params)) first.
export function syncWalkRecipe(p: WalkRecipeParams): void {
  const forward = finiteParam(p.baseArmForward, DEFAULTS.baseArmForward);
  const drop = finiteParam(p.baseArmDrop, DEFAULTS.baseArmDrop);
  const bend = finiteParam(p.baseArmBend, DEFAULTS.baseArmBend);
  const curl = finiteParam(p.baseHandCurl, DEFAULTS.baseHandCurl);
  const bobAmp = finiteParam(p.walkBobAmpH, DEFAULTS.walkBobAmpH);
  const bobMean = finiteParam(p.walkBobMeanH, DEFAULTS.walkBobMeanH);
  const terms = WALK_RECIPE.terms;
  for (let i = 0; i < terms.length; i += 1) {
    const term = terms[i];
    if (term.curve === C.KEYS) {
      const b = term.bone;
      if (term.axis === 1 && b === B.FOREARM_L) term.bias = -bend;
      else if (term.axis === 1 && b === B.FOREARM_R) term.bias = bend;
      else if (term.axis === 1 && b === B.HAND_L) term.bias = -curl;
      else if (term.axis === 1 && b === B.HAND_R) term.bias = curl;
      else if (term.axis === 0 && b === B.UPPER_ARM_L) term.bias = forward;
      else if (term.axis === 2 && b === B.UPPER_ARM_L) term.bias = drop;
      else if (term.axis === 0 && b === B.UPPER_ARM_R) term.bias = -forward;
      else if (term.axis === 2 && b === B.UPPER_ARM_R) term.bias = -drop;
      continue;
    }
    if (term.bone === B.ROOT && term.curve === C.COSINE2) {
      term.amp = bobAmp;
      term.bias = bobMean;
    }
  }
}

// SLAM_RECIPE: solution §3.3 (biomechanical estimates; procedural additive layer).
// Drivers: phase=clamp(elapsed/0.96,0,1), amount=slam.ikWeight, swing=sideSign*ikWeight
// (left +1 / right -1), contact, impactAge=contactAge, impactAmp=contact/hold.
// Selected arm chain and ROOT untouched. SHOULDER_L/R, UPPER_ARM_R/FOREARM_R are role bones:
// glue swaps L/R when slam.side is right.
export const SLAM_RECIPE: SynergyRecipe = {
  id: "slam",
  terms: [
    // spine pitch x: lift->drop rise->hold peak->recover fall
    {
      bone: B.SPINE, axis: 0, curve: C.ENVELOPE, amp: DEFAULTS.slamSpinePitch, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1,
      window: [0.1, 0.5, 0.68, 0.95],
    },
    // spine roll z: sign follows swing (side)
    {
      bone: B.SPINE, axis: 2, curve: C.ENVELOPE, amp: DEFAULTS.slamSpineRoll, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.SWING, gateSign: 1,
      window: [0.1, 0.5, 0.68, 0.95],
    },
    // selected shoulder y/z
    {
      bone: B.SHOULDER_L, axis: 1, curve: C.ENVELOPE, amp: DEFAULTS.slamShoulderSelYaw, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1,
      window: [0.1, 0.5, 0.68, 0.95],
    },
    {
      bone: B.SHOULDER_L, axis: 2, curve: C.ENVELOPE, amp: DEFAULTS.slamShoulderSelRoll, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1,
      window: [0.1, 0.5, 0.68, 0.95],
    },
    // opposite shoulder small
    {
      bone: B.SHOULDER_R, axis: 1, curve: C.ENVELOPE, amp: DEFAULTS.slamShoulderOppYaw, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1,
      window: [0.1, 0.5, 0.68, 0.95],
    },
    // head nod x + yaw toward hand; neck 0.4x
    {
      bone: B.HEAD, axis: 0, curve: C.ENVELOPE, amp: DEFAULTS.slamHeadNod, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1,
      window: [0.15, 0.5, 0.68, 0.95],
    },
    {
      bone: B.HEAD, axis: 1, curve: C.ENVELOPE, amp: DEFAULTS.slamHeadYaw, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.SWING, gateSign: 1,
      window: [0.15, 0.5, 0.68, 0.95],
    },
    {
      bone: B.NECK, axis: 0, curve: C.ENVELOPE, amp: DEFAULTS.slamNeckNod, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1,
      window: [0.15, 0.5, 0.68, 0.95],
    },
    // other arm upperArm z + foreArm y
    {
      bone: B.UPPER_ARM_R, axis: 2, curve: C.ENVELOPE, amp: DEFAULTS.slamArmOppZ, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1,
      window: [0.1, 0.5, 0.68, 0.95],
    },
    {
      bone: B.FOREARM_R, axis: 1, curve: C.ENVELOPE, amp: DEFAULTS.slamForeArmOppY, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1,
      window: [0.1, 0.5, 0.68, 0.95],
    },
    // landing recoil overshoot
    {
      bone: B.SPINE, axis: 0, curve: C.IMPACT, amp: DEFAULTS.slamRecoil, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1, decay: DEFAULTS.slamRecoilDecay,
    },
    {
      bone: B.HEAD, axis: 0, curve: C.IMPACT, amp: DEFAULTS.slamRecoil, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1, decay: DEFAULTS.slamRecoilDecay,
    },
  ],
};

// SIT_CLAMP_RECIPE: solution §4.2 design-only skeleton (not wired in this round).
export const SIT_CLAMP_RECIPE: SynergyRecipe = {
  id: "sit-clamp",
  terms: [
    {
      bone: B.HIPS, axis: 1, curve: C.SINE, amp: 0.04, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.SWING, gateSign: 1,
    },
    {
      bone: B.HIPS, axis: 2, curve: C.SINE, amp: 0.05, bias: 0,
      phaseOffset: 0.1, lag: 0, gate: G.SWING, gateSign: 1,
    },
    {
      bone: B.SPINE, axis: 2, curve: C.SINE, amp: 0.06, bias: 0,
      phaseOffset: 0.1, lag: 0, gate: G.SWING, gateSign: -1,
    },
    {
      bone: B.SPINE, axis: 0, curve: C.SINE, amp: 0.05, bias: 0,
      phaseOffset: 0.05, lag: 0, gate: G.AMOUNT, gateSign: 1,
    },
    {
      bone: B.UPPER_ARM_L, axis: 2, curve: C.ENVELOPE, amp: 0.05, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1,
      pair: 1, mirror: 1, window: [0, 0.25, 0.75, 1],
    },
    {
      bone: B.FOREARM_L, axis: 1, curve: C.ENVELOPE, amp: 0.05, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.WEIGHT, gateSign: 1,
      pair: 1, mirror: -1, window: [0, 0.25, 0.75, 1],
    },
    {
      bone: B.HEAD, axis: 0, curve: C.ENVELOPE, amp: 0.08, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.AMOUNT, gateSign: 1,
      window: [0, 0.2, 0.8, 1],
    },
    {
      bone: B.HEAD, axis: 1, curve: C.SINE, amp: 0.05, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.SWING, gateSign: 1,
    },
    {
      bone: B.ROOT, axis: 1, curve: C.ENVELOPE, amp: -0.008, bias: 0,
      phaseOffset: 0, lag: 0, gate: G.AMOUNT, gateSign: 1, unit: 1,
      window: [0, 0.3, 0.7, 1],
    },
  ],
};
