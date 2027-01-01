// 变量名保留原版（逐式搬运）
import { Euler, Quaternion, Vector3 } from "three";
import { FootOrientPlan, FootIndex, Gait } from "./types";
import { solveFootOrientation } from "./foot";
import { clamp, lerp, smoothstep } from "./math";
import { DEFAULTS } from "./params";
import {
  ORACLE_MOTION_TEMPLATE_GLANCE,
  ORACLE_MOTION_TEMPLATE_IDLE,
  ORACLE_MOTION_TEMPLATE_LEFT,
  ORACLE_MOTION_TEMPLATE_LOOK_FEET,
  ORACLE_MOTION_TEMPLATE_META,
  ORACLE_MOTION_TEMPLATE_RIGHT,
  ORACLE_MOTION_TEMPLATE_RUN,
  ORACLE_MOTION_TEMPLATE_WALK,
} from "./tables";
import {
  SYNERGY_BONE,
  WALK_RECIPE,
  createSynergyOutput,
  fillSynergy,
  syncWalkRecipe,
  type SynergyDrivers,
  type SynergyOutput,
} from "./synergy";

export interface WalkingState {
  walk: unknown;
  sample: unknown;
  gait: { amount: number } | null;
  swing: number;
}

export function isWalking(state: WalkingState): boolean {
  if (state.walk) return true;
  if (state.sample) return false;
  // 原版 c = !sample && !stun && !tiny && !showcase && gait；stun/tiny/showcase 本轮恒 false
  return (state.gait?.amount ?? 0) > 0.02 || Math.abs(state.swing) > 0.02;
}

export interface WalkLeanInput {
  h: number;
  yaw: number;
  feet: [Vector3, Vector3];
  gait: Gait | null;
  velocity: Vector3;
  sample: unknown;
  walking: boolean;
  dt: number;
  time: number;
  prevLean: Vector3;
  walkSpeedFactor?: number;
}

export interface WalkLeanResult {
  walkLean: Vector3;
  rootWorldOffset: Vector3;
  spineTargetDir: Vector3;
}

export function computeWalkLean(input: WalkLeanInput): WalkLeanResult {
  const rootQuat = new Quaternion().setFromEuler(
    new Euler(0, input.yaw + Math.PI, 0),
  );
  // 原版 c = !l(sample) && !stun && !tiny && !s && e.gait；stun/tiny/showcase 本轮恒 false
  const c = input.sample ? null : input.gait;
  const f = c
    ? new Vector3(
        c.turn * DEFAULTS.walkLeanTurnX,
        0,
        c.amount * lerp(input.walkSpeedFactor ?? DEFAULTS.walkSpeedFactor, DEFAULTS.walkLeanRunSpeed, c.run),
      )
    : input.velocity
        .clone()
        .divideScalar(input.h)
        .applyQuaternion(rootQuat.clone().invert());
  const walkLean = input.prevLean
    .clone()
    .lerp(f, 1 - Math.exp(-input.dt * DEFAULTS.walkLeanSmoothRate));
  const u = (input.feet[1].y - input.feet[0].y) / input.h;
  const D = clamp(u * DEFAULTS.walkSwayFootRate, -1, 1);
  const rootLocalX = input.walking ? DEFAULTS.walkSwayX * D * input.h : 0;
  const rootWorldOffset = new Vector3(rootLocalX, 0, 0).applyQuaternion(rootQuat);
  const spineTargetDir = new Vector3(
    walkLean.x * DEFAULTS.walkSpineLeanX,
    1,
    DEFAULTS.walkSpineBaseZ + walkLean.z * DEFAULTS.walkSpineLeanZ,
  );
  return { walkLean, rootWorldOffset, spineTargetDir };
}

export interface WalkBodyInput {
  walking: boolean;
  phase: number;
  amount: number;
  swing: number;
}

export interface WalkBody {
  hipsX: number;
  hipsYaw: number;
  hipsRoll: number;
  spineRoll: number;
  spineTwist: number;
  headX: number;
  headY: number;
  headZ: number;
  neckX: number;
  upperBody2X: number;
  upperBody2Y: number;
  upperBody2Z: number;
}

type WalkBodyParams = { [K in keyof typeof DEFAULTS]: number };

const WALK_BODY_OUT: SynergyOutput = createSynergyOutput();
const WALK_BODY_DRIVERS: SynergyDrivers = {
  phase: 0,
  amount: 0,
  swing: 0,
  targetDx: 0,
  targetDy: 0,
  targetDz: 0,
  speed: 0,
  impactAge: -1,
  impactAmp: 0,
  contact: 0,
};

function readSynergy(out: SynergyOutput, bone: number, axis: number): number {
  for (let i = 0; i < out.count; i += 1) {
    if (out.bone[i] === bone && out.axis[i] === axis) return out.value[i];
  }
  return 0;
}

export function createWalkBody(): WalkBody {
  return {
    hipsX: 0,
    hipsYaw: 0,
    hipsRoll: 0,
    spineRoll: 0,
    spineTwist: 0,
    headX: 0,
    headY: 0,
    headZ: 0,
    neckX: 0,
    upperBody2X: 0,
    upperBody2Y: 0,
    upperBody2Z: 0,
  };
}

export function fillWalkBody(
  out: WalkBody,
  input: WalkBodyInput,
  params: WalkBodyParams = DEFAULTS,
): void {
  const phaseRaw = Number.isFinite(input.phase) ? input.phase : 0;
  const phase = phaseRaw - Math.floor(phaseRaw);
  const amount = clamp(Number.isFinite(input.amount) ? input.amount : 0, 0, 1);
  const swing = Number.isFinite(input.swing) ? input.swing : 0;
  const active = input.walking && amount > 0.02;
  if (!active) {
    out.hipsX = 0;
    out.hipsYaw = 0;
    out.hipsRoll = 0;
    out.spineRoll = 0;
    out.spineTwist = 0;
    out.headX = 0;
    out.headY = 0;
    out.headZ = 0;
    out.neckX = 0;
    out.upperBody2X = 0;
    out.upperBody2Y = 0;
    out.upperBody2Z = 0;
    return;
  }
  WALK_BODY_DRIVERS.phase = phase;
  WALK_BODY_DRIVERS.amount = amount;
  WALK_BODY_DRIVERS.swing = swing;
  syncWalkRecipe(params);
  fillSynergy(WALK_BODY_OUT, WALK_RECIPE, WALK_BODY_DRIVERS);
  out.hipsX = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.HIPS, 0);
  out.hipsYaw = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.HIPS, 1);
  out.hipsRoll = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.HIPS, 2);
  out.spineRoll = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.SPINE, 2);
  out.spineTwist = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.SPINE, 1);
  out.headX = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.HEAD, 0);
  out.headY = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.HEAD, 1);
  out.headZ = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.HEAD, 2);
  out.neckX = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.NECK, 0);
  out.upperBody2X = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.UPPER_BODY2, 0);
  out.upperBody2Y = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.UPPER_BODY2, 1);
  out.upperBody2Z = readSynergy(WALK_BODY_OUT, SYNERGY_BONE.UPPER_BODY2, 2);
}

export interface LegPosePlanInput {
  h: number;
  p: Vector3;
  yaw: number;
  feet: [Vector3, Vector3];
  last: FootIndex;
  twist?: number;
  tilt?: number;
  gait: Gait | null;
  dt: number;
  sole: [number, number];
  plantYaw: [number, number];
  walking: boolean;
}

export function computeFootTargets(
  feet: [Vector3, Vector3],
  sole: [number, number],
  h: number,
): [Vector3, Vector3] {
  const make = (i: FootIndex): Vector3 =>
    feet[i].clone().add(new Vector3(0, sole[i] * h, 0));
  return [make(0), make(1)];
}

export function planLegPose(input: LegPosePlanInput): FootOrientPlan {
  const walking = input.walking;
  const footTargets = computeFootTargets(input.feet, input.sole, input.h);
  const tilts: [number, number] = [0, 0];
  const footYaws: [number, number] = [0, 0];
  const plantYaw: [number, number] = [input.plantYaw[0], input.plantYaw[1]];

  for (const side of [0, 1] as const) {
    const res = solveFootOrientation({
      side,
      h: input.h,
      p: input.p,
      yaw: input.yaw,
      feet: input.feet,
      dt: input.dt,
      last: input.last,
      twist: input.twist,
      tilt: input.tilt,
      gait: input.gait,
      walking,
      plantYaw: input.plantYaw[side],
    });
    tilts[side] = res.tilt;
    footYaws[side] = res.yaw;
    plantYaw[side] = res.plantYaw;
  }

  return { footTargets, tilts, footYaws, plantYaw };
}

export interface MotionState {
  current: Float32Array;
  target: Float32Array;
  glance: Float32Array;
  restTime: number;
  time: number;
  hasTime: boolean;
  showcase: boolean;
  dizzy: number;
}

export function createMotionState(): MotionState {
  return {
    current: new Float32Array(51),
    target: new Float32Array(51),
    glance: new Float32Array(2),
    restTime: 0,
    time: 0,
    hasTime: false,
    showcase: false,
    dizzy: 0,
  };
}

export function resetMotionState(ms: MotionState): void {
  ms.current.fill(0);
  ms.target.fill(0);
  ms.glance.fill(0);
  ms.restTime = 0;
  ms.time = 0;
  ms.hasTime = false;
  ms.showcase = false;
  ms.dizzy = 0;
}

export interface MotionTickInput {
  gait: Gait | null;
  walk: unknown;
  action: unknown;
  sample: unknown;
  lookPoint?: unknown;
  aiFocus?: unknown;
  stun?: number | boolean;
}

function goTemplate(
  template: readonly number[],
  frames: number,
  phase: number,
  target: Float32Array,
  weight: number,
  cyclic: boolean,
  channels: number,
): void {
  if (!(weight > 0)) return;
  const a = cyclic
    ? (phase - Math.floor(phase)) * frames
    : clamp(phase, 0, 1) * (frames - 1);
  const r = Math.floor(a);
  const f = a - r;
  const r0 = cyclic ? ((r % frames) + frames) % frames : Math.min(frames - 1, Math.max(0, r));
  const r1 = cyclic ? (r0 + 1) % frames : Math.min(frames - 1, r0 + 1);
  const base0 = r0 * channels;
  const base1 = r1 * channels;
  const scale = weight * ORACLE_MOTION_TEMPLATE_META.unitScale;
  for (let c = 0; c < channels; c += 1) {
    target[c] += lerp(template[base0 + c], template[base1 + c], f) * scale;
  }
}

const MOTION_IDLE_SECONDS = 8.33333;
const MOTION_LOOK_SECONDS = 5.66667;

export function tickMotionState(
  ms: MotionState,
  input: MotionTickInput,
  dt: number,
  time: number,
  showcase = false,
): void {
  const meta = ORACLE_MOTION_TEMPLATE_META;
  const stun = !!input.stun;
  const r =
    !stun && !input.action && !input.sample && !showcase && input.gait
      ? input.gait
      : null;
  const l = Math.abs(r ? r.turn : 0);
  const h = (r ? r.amount : 0) * (1 - l);
  const d = r ? r.run : 0;
  const changed =
    !ms.hasTime || ms.time > time || time - ms.time > 0.5 || ms.showcase !== showcase;
  ms.showcase = showcase;
  const f = 1 - l - h;
  const u =
    f > 0.98 &&
    !input.walk &&
    !stun &&
    !input.action &&
    !input.sample &&
    !input.lookPoint &&
    !input.aiFocus;
  const period = MOTION_IDLE_SECONDS + MOTION_LOOK_SECONDS;
  ms.restTime = changed || !u ? 0 : (ms.restTime + dt) % period;
  const m = ms.restTime - MOTION_IDLE_SECONDS;
  const g =
    smoothstep(m, 0, 0.62) * smoothstep(MOTION_LOOK_SECONDS - m, 0, 0.72);
  const y = m / MOTION_LOOK_SECONDS;
  const b = 0.58 * g;
  ms.target.fill(0);
  ms.glance.fill(0);
  goTemplate(
    ORACLE_MOTION_TEMPLATE_IDLE,
    meta.idleFrames,
    ms.restTime / MOTION_IDLE_SECONDS,
    ms.target,
    f * (1 - b),
    true,
    meta.channels,
  );
  goTemplate(
    ORACLE_MOTION_TEMPLATE_LOOK_FEET,
    meta.lookFeetFrames,
    y,
    ms.target,
    f * b,
    false,
    meta.channels,
  );
  goTemplate(
    ORACLE_MOTION_TEMPLATE_GLANCE,
    meta.glanceFrames,
    y,
    ms.glance,
    f * g,
    false,
    meta.glanceChannels,
  );
  if (r) {
    goTemplate(
      ORACLE_MOTION_TEMPLATE_WALK,
      meta.walkFrames,
      r.phase,
      ms.target,
      h * (1 - d),
      true,
      meta.channels,
    );
    goTemplate(
      ORACLE_MOTION_TEMPLATE_RUN,
      meta.runFrames,
      r.phase,
      ms.target,
      h * d,
      true,
      meta.channels,
    );
    goTemplate(
      r.turn < 0 ? ORACLE_MOTION_TEMPLATE_RIGHT : ORACLE_MOTION_TEMPLATE_LEFT,
      r.turn < 0 ? meta.rightFrames : meta.leftFrames,
      r.rate,
      ms.target,
      l,
      false,
      meta.channels,
    );
  }
  const w = changed ? 1 : 1 - Math.exp(-dt * (18 + h * 19));
  for (let i = 0; i < meta.channels; i += 1) {
    ms.current[i] = lerp(ms.current[i], ms.target[i], w);
  }
  const dz0 = changed ? 0 : ms.dizzy;
  ms.dizzy = lerp(dz0, stun ? 1 : 0, 1 - Math.exp(-dt * 9));
  ms.time = time;
  ms.hasTime = true;
}

const ARM_AXIS_X = new Vector3(1, 0, 0);

export function qpAdjustArm(
  ot: Vector3,
  ke: Vector3,
  side: number,
  run: number,
  amount: number,
  footFwd: number,
  weight: number,
): number {
  const r = 1 - run;
  ot.x = lerp(ot.x * side, Math.max(0.105, ot.x * side * 0.82), r) * side;
  ke.x = lerp(ke.x * side, Math.max(0.025, ke.x * side * 0.5), r) * side;
  ot.z -= r * 0.071;
  ke.z += r * 0.083;
  ot.x += side * weight * Math.max(0.062, 0.207 - ot.x * side);
  ke.x += side * weight * Math.max(0.046, 0.126 - ke.x * side);
  const l = Math.atan2(ot.z + ke.z, -ot.y - ke.y);
  const h = 0.022 + side * clamp(footFwd * 2.35, -0.35, 0.35);
  const d = (l - h) * amount * 0.86;
  if (d !== 0) {
    ot.applyAxisAngle(ARM_AXIS_X, d);
    ke.applyAxisAngle(ARM_AXIS_X, d);
  }
  return d;
}

export interface LookState {
  pitch: number | null;
  yaw: number;
  wasShowcase: boolean;
  lastTime: number;
  hasLastTime: boolean;
}

export function createLookState(): LookState {
  return { pitch: null, yaw: 0, wasShowcase: false, lastTime: 0, hasLastTime: false };
}

export function resetLookState(look: LookState): void {
  look.pitch = null;
  look.yaw = 0;
  look.wasShowcase = false;
  look.lastTime = 0;
  look.hasLastTime = false;
}

export interface LookInput {
  dt: number;
  time: number;
  yaw: number;
  h: number;
  pX: number;
  pY: number;
  pZ: number;
  gaitAmount: number;
  glanceL: number;
  isAction: boolean;
  isSample: boolean;
  hasLookPoint: boolean;
  hasGoal: boolean;
  goalX: number;
  goalY: number;
  goalZ: number;
  goalAi: boolean;
  aiFocus: boolean;
  lineup: boolean;
  stun: boolean;
  eye: number;
}

export interface LookResult {
  pitch: number;
  yaw: number;
  D: boolean;
}

export function stepLook(look: LookState, input: LookInput): LookResult {
  const D = input.isAction || input.isSample || input.hasLookPoint;
  const hasU = input.hasGoal || input.hasLookPoint;
  const ux = input.hasGoal ? input.goalX : input.hasLookPoint ? 0 : 0;
  const H = hasU ? ux - input.pX : 0;
  const Z = hasU ? (input.hasGoal ? input.goalZ : 0) - input.pZ : 0;
  const Y = smoothstep(input.gaitAmount, 0, 0.58);
  const K = hasU && (input.goalAi || input.aiFocus);
  const uy = input.hasGoal ? input.goalY : 0;
  let q: number;
  if (input.lineup) q = 0.046 + 0.59 * input.glanceL;
  else if (input.stun) q = 0.36;
  else if (K)
    q = clamp(
      0.92 * Math.atan2(input.eye * input.h + input.pY - uy, Math.hypot(H, Z)),
      0.54,
      0.99,
    );
  else if (D) q = 0.367;
  else q = 0.279 + 0.21 * Y + 0.44 * input.glanceL;
  const W =
    look.pitch === null ||
    (look.hasLastTime && input.time < look.lastTime) ||
    look.wasShowcase !== input.lineup;
  look.wasShowcase = input.lineup;
  const Q = W ? 1 : 1 - Math.exp(-input.dt * (D ? 8 : 4.8));
  look.pitch = W ? q : lerp(look.pitch as number, q, Q);
  const J = -(H * Math.cos(input.yaw) - Z * Math.sin(input.yaw)) / input.h;
  look.yaw = lerp(W ? 0 : look.yaw || 0, clamp(J * 1.6, -0.2, 0.2), Q);
  look.lastTime = input.time;
  look.hasLastTime = true;
  return { pitch: look.pitch, yaw: look.yaw, D };
}
