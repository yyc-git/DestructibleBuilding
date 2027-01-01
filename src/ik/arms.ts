import { clamp } from "./math";
import { DEFAULTS } from "./params";

export interface Vec3Channel {
  x: number;
  y: number;
  z: number;
}

export interface ArmChannels {
  shoulderL: Vec3Channel;
  shoulderR: Vec3Channel;
  upperArmL: Vec3Channel;
  upperArmR: Vec3Channel;
  foreArmL: Vec3Channel;
  foreArmR: Vec3Channel;
  handL: Vec3Channel;
  handR: Vec3Channel;
  fingersL: Float32Array;
  fingersR: Float32Array;
}

export interface ArmSwingInput {
  gait: { phase: number; amount: number } | null;
  swing: number;
  time: number;
}

export type ArmParams = { [K in keyof typeof DEFAULTS]: number };

const FINGER_COUNT = 15;
const ZERO3 = (): Vec3Channel => ({ x: 0, y: 0, z: 0 });
const ZERO_FINGERS = (): Float32Array =>
  Float32Array.from({ length: FINGER_COUNT }, () => 0);

export const IDLE_FINGER_KEYS = 4;
export const IDLE_FINGER_BONE_COUNT = FINGER_COUNT;
export const IDLE_FINGER_DURATION_S =
  DEFAULTS.idleFingerPeriodTicks / DEFAULTS.idleFingerFps;
// D16: procedural idle finger curve (period 100 ticks @30fps, sine pulse peak at tick 20,
// zero at tick 40, rest identity). Peak angles/constants live in params.ts (single source).
// Finger order matches rig FINGER_BONE_MAP: thumb0-2, index1-3, middle1-3, ring1-3, pinky1-3.
// Thumb axis: left (+x,+y), right (+x,-y); non-thumb about local Z (left -Z, right +Z).
const IDLE_FINGER_THUMB_XL = Math.cos(DEFAULTS.idleFingerThumbAxisAngleL);
const IDLE_FINGER_THUMB_YL = Math.sin(DEFAULTS.idleFingerThumbAxisAngleL);
const IDLE_FINGER_THUMB_XR = Math.cos(DEFAULTS.idleFingerThumbAxisAngleR);
const IDLE_FINGER_THUMB_YR = -Math.sin(DEFAULTS.idleFingerThumbAxisAngleR);

function idleFingerWeight(time: number): number {
  const t = finiteOr(time, 0);
  const period = DEFAULTS.idleFingerPeriodTicks;
  const raw = t * DEFAULTS.idleFingerFps;
  const f = raw - Math.floor(raw / period) * period;
  const peak = DEFAULTS.idleFingerPeakTick;
  if (f <= peak) {
    const u = Math.sin((Math.PI * 0.5 * f) / peak);
    return u * u;
  }
  const back = DEFAULTS.idleFingerReturnTick;
  if (f <= back) {
    const u = Math.sin((Math.PI * 0.5 * (back - f)) / (back - peak));
    return u * u;
  }
  return 0;
}

function idleFingerPeakAngle(bone: number): number {
  switch (bone) {
    case 0:
      return 0;
    case 1:
    case 2:
      return DEFAULTS.idleFingerThumbCurl;
    case 3:
    case 4:
      return DEFAULTS.idleFingerIndexCurl;
    case 5:
      return DEFAULTS.idleFingerIndexTipCurl;
    case 6:
    case 7:
      return DEFAULTS.idleFingerMiddleCurl;
    case 8:
      return DEFAULTS.idleFingerMiddleTipCurl;
    case 9:
    case 10:
      return DEFAULTS.idleFingerRingCurl;
    case 11:
      return DEFAULTS.idleFingerRingTipCurl;
    case 12:
    case 13:
      return DEFAULTS.idleFingerPinkyCurl;
    case 14:
      return DEFAULTS.idleFingerPinkyTipCurl;
    default:
      return 0;
  }
}

function sampleSideIdleFingers(
  out: Float32Array,
  offset: number,
  thumbX: number,
  thumbY: number,
  zSign: number,
  weight: number,
): void {
  for (let i = 0; i < FINGER_COUNT; i++) {
    const base = offset + i * IDLE_FINGER_KEYS;
    const angle = idleFingerPeakAngle(i) * weight;
    if (angle <= 0) {
      out[base] = 0;
      out[base + 1] = 0;
      out[base + 2] = 0;
      out[base + 3] = 1;
      continue;
    }
    const half = 0.5 * angle;
    const s = Math.sin(half);
    if (i < 3) {
      out[base] = thumbX * s;
      out[base + 1] = thumbY * s;
      out[base + 2] = 0;
    } else {
      out[base] = 0;
      out[base + 1] = 0;
      out[base + 2] = zSign * s;
    }
    out[base + 3] = Math.cos(half);
  }
}

export function sampleIdleFingerQuats(out: Float32Array, time: number): void {
  const weight = clamp(idleFingerWeight(time), 0, 1);
  const half = FINGER_COUNT * IDLE_FINGER_KEYS;
  sampleSideIdleFingers(
    out,
    0,
    IDLE_FINGER_THUMB_XL,
    IDLE_FINGER_THUMB_YL,
    -1,
    weight,
  );
  sampleSideIdleFingers(
    out,
    half,
    IDLE_FINGER_THUMB_XR,
    IDLE_FINGER_THUMB_YR,
    1,
    weight,
  );
}

export function createArmChannels(): ArmChannels {
  return {
    shoulderL: ZERO3(),
    shoulderR: ZERO3(),
    upperArmL: ZERO3(),
    upperArmR: ZERO3(),
    foreArmL: ZERO3(),
    foreArmR: ZERO3(),
    handL: ZERO3(),
    handR: ZERO3(),
    fingersL: ZERO_FINGERS(),
    fingersR: ZERO_FINGERS(),
  };
}

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

function reset3(c: Vec3Channel): void {
  c.x = 0;
  c.y = 0;
  c.z = 0;
}

function writeFinger(out: Float32Array, base: number, curl: number, tip: number, sign: number): void {
  const c = sign * curl;
  out[base] = c;
  out[base + 1] = c;
  out[base + 2] = c * tip;
}

function fillSideFingers(
  out: Float32Array,
  params: ArmParams,
  sign: number,
): void {
  const thumb = finiteOr(params.baseFingerCurlThumb, DEFAULTS.baseFingerCurlThumb);
  const index = finiteOr(params.baseFingerCurlIndex, DEFAULTS.baseFingerCurlIndex);
  const middle = finiteOr(params.baseFingerCurlMiddle, DEFAULTS.baseFingerCurlMiddle);
  const ring = finiteOr(params.baseFingerCurlRing, DEFAULTS.baseFingerCurlRing);
  const pinky = finiteOr(params.baseFingerCurlPinky, DEFAULTS.baseFingerCurlPinky);
  const tip = finiteOr(params.fingerTipRatio, DEFAULTS.fingerTipRatio);
  writeFinger(out, 0, thumb, 1, sign);
  writeFinger(out, 3, index, tip, sign);
  writeFinger(out, 6, middle, tip, sign);
  writeFinger(out, 9, ring, tip, sign);
  writeFinger(out, 12, pinky, tip, sign);
}

export function fillBasePose(out: ArmChannels, params: ArmParams = DEFAULTS): void {
  const drop = params.baseArmDrop;
  const forward = params.baseArmForward;
  const bend = params.baseArmBend;
  const hand = params.baseHandCurl;

  reset3(out.shoulderL);
  reset3(out.shoulderR);
  out.upperArmL.x = -forward;
  out.upperArmL.y = 0;
  out.upperArmL.z = -drop;
  out.upperArmR.x = forward;
  out.upperArmR.y = 0;
  out.upperArmR.z = drop;
  out.foreArmL.x = 0;
  out.foreArmL.y = bend;
  out.foreArmL.z = 0;
  out.foreArmR.x = 0;
  out.foreArmR.y = -bend;
  out.foreArmR.z = 0;
  out.handL.x = 0;
  out.handL.y = hand;
  out.handL.z = 0;
  out.handR.x = 0;
  out.handR.y = -hand;
  out.handR.z = 0;

  fillSideFingers(out.fingersL, params, 1);
  fillSideFingers(out.fingersR, params, -1);
}

// B2-4 single-writer: arm rotation channels are written once by glue applySynergyChannels
// from SYNERGY_OUT (WALK_RECIPE). This adapter must not write arm channels again; it only
// refreshes finger curls from params so applyArmFingers remains non-empty.
export function fillArmSwing(
  out: ArmChannels,
  input: ArmSwingInput,
  params: ArmParams = DEFAULTS,
): void {
  void input;
  fillSideFingers(out.fingersL, params, 1);
  fillSideFingers(out.fingersR, params, -1);
}

export function countArmSpan(out: ArmChannels): number {
  let n = 0;
  const hit = (v: number): void => {
    if (Math.abs(v) > 1e-9) n += 1;
  };
  for (const key of [
    "shoulderL",
    "shoulderR",
    "upperArmL",
    "upperArmR",
    "foreArmL",
    "foreArmR",
    "handL",
    "handR",
  ] as const) {
    const c = out[key];
    hit(c.x);
    hit(c.y);
    hit(c.z);
  }
  for (let i = 0; i < out.fingersL.length; i += 1) {
    hit(out.fingersL[i]);
    hit(out.fingersR[i]);
  }
  return n;
}
