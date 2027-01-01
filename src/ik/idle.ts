import type { SkillState } from "./skill-state";
import { isWalking } from "./pose-plan";
import type { DEFAULTS } from "./params";

const TAU = Math.PI * 2;

export interface IdleChannels {
  spinePitch: number;
  spineRoll: number;
  upperBody2Pitch: number;
  upperBody2Yaw: number;
  neckPitch: number;
  headPitch: number;
  headYaw: number;
  shoulderL: number;
  shoulderR: number;
  upperArmL: number;
  upperArmR: number;
  foreArmL: number;
  foreArmR: number;
  handL: number;
  handR: number;
}

export interface IdleParams {
  idleBreathFreq: number;
  idleSwayFreq: number;
  idleSpinePitchAmp: number;
  idleSpineRollAmp: number;
  idleUpperBody2PitchAmp: number;
  idleUpperBody2YawAmp: number;
  idleNeckPitchAmp: number;
  idleHeadPitchAmp: number;
  idleHeadYawAmp: number;
  idleShoulderAmp: number;
  idleUpperArmAmp: number;
  idleForeArmAmp: number;
  idleHandAmp: number;
  idleFadeInRate: number;
  idleFadeOutRate: number;
}

export function createIdleChannels(): IdleChannels {
  return {
    spinePitch: 0,
    spineRoll: 0,
    upperBody2Pitch: 0,
    upperBody2Yaw: 0,
    neckPitch: 0,
    headPitch: 0,
    headYaw: 0,
    shoulderL: 0,
    shoulderR: 0,
    upperArmL: 0,
    upperArmR: 0,
    foreArmL: 0,
    foreArmR: 0,
    handL: 0,
    handR: 0,
  };
}

export function isIdleActive(state: SkillState): boolean {
  return !state.action && !isWalking(state);
}

export function updateIdleWeight(
  prev: number,
  dt: number,
  active: boolean,
  params: IdleParams,
): number {
  const target = active ? 1 : 0;
  const rate = active ? params.idleFadeInRate : params.idleFadeOutRate;
  const step = dt > 0 ? dt : 0;
  let w = target + (prev - target) * Math.exp(-rate * step);
  if (w < 0) w = 0;
  else if (w > 1) w = 1;
  if (!active && w < 1e-3) w = 0;
  return w;
}

export function fillIdleChannels(
  out: IdleChannels,
  time: number,
  weight: number,
  params: IdleParams,
): IdleChannels {
  const w = weight <= 0 ? 0 : weight > 1 ? 1 : weight;
  if (w === 0) {
    out.spinePitch = 0;
    out.spineRoll = 0;
    out.upperBody2Pitch = 0;
    out.upperBody2Yaw = 0;
    out.neckPitch = 0;
    out.headPitch = 0;
    out.headYaw = 0;
    out.shoulderL = 0;
    out.shoulderR = 0;
    out.upperArmL = 0;
    out.upperArmR = 0;
    out.foreArmL = 0;
    out.foreArmR = 0;
    out.handL = 0;
    out.handR = 0;
    return out;
  }
  const breath = time * TAU * params.idleBreathFreq;
  const sway = time * TAU * params.idleSwayFreq;
  out.spinePitch = params.idleSpinePitchAmp * w * Math.sin(breath);
  out.spineRoll = params.idleSpineRollAmp * w * Math.sin(sway);
  out.upperBody2Pitch = params.idleUpperBody2PitchAmp * w * Math.sin(breath + 0.6);
  out.upperBody2Yaw = params.idleUpperBody2YawAmp * w * Math.sin(sway + 0.35);
  out.neckPitch = params.idleNeckPitchAmp * w * Math.sin(breath + 1.0);
  out.headPitch = params.idleHeadPitchAmp * w * Math.sin(breath + 1.25);
  out.headYaw = params.idleHeadYawAmp * w * Math.sin(sway + 0.8);
  out.shoulderL = params.idleShoulderAmp * w * Math.sin(sway + 0.4);
  out.shoulderR = params.idleShoulderAmp * w * Math.sin(sway + 0.55);
  out.upperArmL = params.idleUpperArmAmp * w * Math.sin(breath + 0.19);
  out.upperArmR = params.idleUpperArmAmp * w * Math.sin(breath + 0.31);
  out.foreArmL = params.idleForeArmAmp * w * Math.sin(breath + 0.47);
  out.foreArmR = params.idleForeArmAmp * w * Math.sin(breath + 0.53);
  out.handL = params.idleHandAmp * w * Math.sin(sway + 0.7);
  out.handR = params.idleHandAmp * w * Math.sin(sway + 0.83);
  return out;
}
