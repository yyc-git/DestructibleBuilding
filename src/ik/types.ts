import { Vector3, Quaternion } from "three";

export type FootIndex = 0 | 1;

export interface RigStatic {
  h: number;
  upper: [number, number];
  lower: [number, number];
  sole: [number, number];
}

export interface Gait {
  phase: number;
  amount: number;
  run: number;
  turn: number;
  rate: number;
}

export interface StepSample {
  forward: number;
  height: number;
  pitch: number;
}

export interface LegIKInput {
  side: FootIndex;
  h: number;
  upper: number;
  lower: number;
  hipWorld: Vector3;
  shinWorld: Vector3;
  footWorld: Vector3;
  thighWorldQuat: Quaternion;
  shinWorldQuat: Quaternion;
  footRestWorldQuat: Quaternion;
  thighParentWorldQuat: Quaternion;
  footTargetWorld: Vector3;
  rootQuat: Quaternion;
  kneeHintMix: number;
  footTilt: number;
  footYaw: number;
  kneeHint?: Vector3;
}

export interface LegIKResult {
  thighWorldQuat: Quaternion;
  shinWorldQuat: Quaternion;
  footWorldQuat: Quaternion;
  thighLocalQuat: Quaternion;
  shinLocalQuat: Quaternion;
  footLocalQuat: Quaternion;
  kneeWorld: Vector3;
  reachedWorld: Vector3;
  residual: number;
  extension: number;
  clampLow: boolean;
  clampHigh: boolean;
  degenerate: boolean;
}

export interface FootOrientInput {
  side: FootIndex;
  h: number;
  p: Vector3;
  yaw: number;
  feet: [Vector3, Vector3];
  dt: number;
  last: FootIndex;
  twist?: number;
  tilt?: number;
  gait?: Gait | null;
  walking: boolean;
  plantYaw: number;
}

export interface FootOrientResult {
  tilt: number;
  yaw: number;
  plantYaw: number;
}

export interface FootOrientPlan {
  footTargets: [Vector3, Vector3];
  tilts: [number, number];
  footYaws: [number, number];
  plantYaw: [number, number];
}
