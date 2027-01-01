// 变量名保留原版（逐式搬运）
import { Euler, Quaternion, Vector3 } from "three";
import { LegIKInput, LegIKResult } from "./types";
import { clamp } from "./math";
import { DEFAULTS } from "./params";

export function solveLegIK(input: LegIKInput): LegIKResult {
  const h = input.h;
  const U = input.upper * h;
  const L = input.lower * h;
  const minLen = Math.abs(U - L) + DEFAULTS.legReachLo * h;
  const maxLen = U + L - DEFAULTS.legReachHi * h;

  const he = input.footTargetWorld.clone().sub(input.hipWorld);
  const rawLen = he.length();
  const degenerate = rawLen < 1e-9;
  const yeW = clamp(rawLen, minLen, maxLen);
  const clampLow = rawLen < minLen;
  const clampHigh = rawLen > maxLen;

  const heN = degenerate ? new Vector3(0, 0, 0) : he.clone().divideScalar(rawLen);
  heN.normalize();

  const sSide = input.side === 0 ? 1 : -1;
  const lat = sSide * clamp(0.07 + input.kneeHintMix * 0.54, 0.045, 0.21);
  const Me = new Vector3(lat, 0, 1).applyQuaternion(input.rootQuat);
  Me.addScaledVector(heN, -Me.dot(heN));
  if (Me.lengthSq() < 1e-12) {
    if (input.kneeHint) {
      Me.copy(input.kneeHint);
    } else {
      Me.copy(new Vector3(0, 1, 0).applyQuaternion(input.rootQuat)).cross(heN);
    }
    Me.addScaledVector(heN, -Me.dot(heN));
  }
  Me.normalize();

  const PeW = (U * U - L * L + yeW * yeW) / (2 * yeW);
  const hSq = Math.max(0, U * U - PeW * PeW);
  const Xe = heN.clone().multiplyScalar(PeW).addScaledVector(Me, Math.sqrt(hSq));
  const kneeWorld = input.hipWorld
    .clone()
    .addScaledVector(Xe.clone().normalize(), U);

  const fromThigh = input.shinWorld.clone().sub(input.hipWorld).normalize();
  const toThigh = kneeWorld.clone().sub(input.hipWorld).normalize();
  const deltaThigh = new Quaternion().setFromUnitVectors(fromThigh, toThigh);
  const thighWorldQuat = deltaThigh.clone().multiply(input.thighWorldQuat);
  const thighLocalQuat = input.thighParentWorldQuat.clone().invert().multiply(thighWorldQuat);

  const shinDirBefore = input.footWorld.clone().sub(input.shinWorld).normalize();
  const shinDirAfterThigh = shinDirBefore.clone().applyQuaternion(deltaThigh).normalize();
  const toShin = input.footTargetWorld.clone().sub(kneeWorld).normalize();
  const deltaShin = new Quaternion().setFromUnitVectors(shinDirAfterThigh, toShin);
  const shinWorldAfterThigh = deltaThigh.clone().multiply(input.shinWorldQuat);
  const shinWorldQuat = deltaShin.clone().multiply(shinWorldAfterThigh);
  const shinLocalQuat = thighWorldQuat.clone().invert().multiply(shinWorldQuat);

  const footWorldQuat = new Quaternion()
    .setFromEuler(new Euler(input.footTilt, input.footYaw, 0, "YXZ"))
    .multiply(input.footRestWorldQuat);
  const footLocalQuat = shinWorldQuat.clone().invert().multiply(footWorldQuat);

  const reachedWorld = kneeWorld.clone().addScaledVector(toShin, L);
  const residual = input.footTargetWorld.clone().sub(reachedWorld).length();

  return {
    thighWorldQuat,
    shinWorldQuat,
    footWorldQuat,
    thighLocalQuat,
    shinLocalQuat,
    footLocalQuat,
    kneeWorld,
    reachedWorld,
    residual,
    extension: yeW / h,
    clampLow,
    clampHigh,
    degenerate,
  };
}

export interface PelvisHeightInput {
  h: number;
  upper: [number, number];
  lower: [number, number];
  thighWorld: [Vector3, Vector3];
  footTargets: [Vector3, Vector3];
  y0?: number;
}

export function solvePelvisHeight(input: PelvisHeightInput): { yOffset: number } {
  const h = input.h;
  let v = input.y0 ?? 0;
  for (let i = 0; i < 2; i++) {
    const d = input.thighWorld[i].clone().sub(input.footTargets[i]).divideScalar(h);
    const reach = input.upper[i] + input.lower[i] - DEFAULTS.legReachLo;
    const allowed = Math.sqrt(
      Math.max(DEFAULTS.pelvisMinSq, reach * reach - d.x * d.x - d.z * d.z),
    );
    v = Math.min(v, allowed - d.y);
  }
  return { yOffset: v };
}
