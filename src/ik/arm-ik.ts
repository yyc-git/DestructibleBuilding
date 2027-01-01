// D26 superseded: 手 IK 公共面已停用（不对外导出）；仅保留内部历史求解模块。
import { Quaternion, Vector3 } from "three";
import { clamp, smoothstep } from "./math";
import { DEFAULTS } from "./params";

export type ArmSide = "left" | "right";
export type SlamPhase = "idle" | "lift" | "drop" | "hold" | "recover";

export const ARM_SIDES: readonly ArmSide[] = ["left", "right"];
export const SLAM_PHASES: readonly SlamPhase[] = ["idle", "lift", "drop", "hold", "recover"];

export function normalizeArmSide(side?: unknown): ArmSide {
  return side === "left" ? "left" : "right";
}

export function armSideIndex(side?: unknown): 0 | 1 {
  return normalizeArmSide(side) === "left" ? 0 : 1;
}

export interface ArmIKInput {
  h: number;
  side: 0 | 1;
  upper: number;
  lower: number;
  shoulderWorld: Vector3;
  elbowWorld: Vector3;
  handWorld: Vector3;
  targetWorld: Vector3;
  elbowHint: Vector3;
  upperWorldQuat: Quaternion;
  lowerWorldQuat: Quaternion;
  upperParentWorldQuat: Quaternion;
  lowerParentWorldQuat: Quaternion;
}

export interface ArmIKOut {
  upperWorldQuat: Quaternion;
  foreArmWorldQuat: Quaternion;
  upperLocalQuat: Quaternion;
  foreArmLocalQuat: Quaternion;
  elbowWorld: Vector3;
  reachedWorld: Vector3;
  residual: number;
  extension: number;
  clampLow: boolean;
  clampHigh: boolean;
  degenerate: boolean;
  valid: boolean;
}

function finite3(x: number, y: number, z: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
}

function finiteQuat(q: Quaternion): boolean {
  return (
    q !== null &&
    q !== undefined &&
    Number.isFinite(q.x) &&
    Number.isFinite(q.y) &&
    Number.isFinite(q.z) &&
    Number.isFinite(q.w)
  );
}

function copyQuatOrIdentity(out: Quaternion, src: Quaternion): void {
  if (finiteQuat(src)) out.copy(src);
  else out.identity();
}

function guardInvalid(input: ArmIKInput, out: ArmIKOut): ArmIKOut {
  out.valid = false;
  out.degenerate = true;
  out.clampLow = false;
  out.clampHigh = true;
  out.extension = 0;
  out.residual = Number.isFinite(input.h) && input.h > 0 ? input.h : 1;
  copyQuatOrIdentity(out.upperWorldQuat, input.upperWorldQuat);
  copyQuatOrIdentity(out.foreArmWorldQuat, input.lowerWorldQuat);
  if (finiteQuat(input.upperParentWorldQuat)) {
    out.upperLocalQuat.copy(input.upperParentWorldQuat).invert().multiply(out.upperWorldQuat);
  } else {
    out.upperLocalQuat.copy(out.upperWorldQuat);
  }
  if (finiteQuat(input.lowerParentWorldQuat)) {
    out.foreArmLocalQuat.copy(input.lowerParentWorldQuat).invert().multiply(out.foreArmWorldQuat);
  } else {
    out.foreArmLocalQuat.copy(out.foreArmWorldQuat);
  }
  if (finite3(input.elbowWorld.x, input.elbowWorld.y, input.elbowWorld.z)) {
    out.elbowWorld.copy(input.elbowWorld);
  } else {
    out.elbowWorld.set(0, 0, 0);
  }
  if (finite3(input.handWorld.x, input.handWorld.y, input.handWorld.z)) {
    out.reachedWorld.copy(input.handWorld);
  } else {
    out.reachedWorld.set(0, 0, 0);
  }
  return out;
}

export function solveArmIK(input: ArmIKInput, out: ArmIKOut): ArmIKOut {
  const valid =
    Number.isFinite(input.h) &&
    input.h > 0 &&
    Number.isFinite(input.upper) &&
    input.upper >= 0 &&
    Number.isFinite(input.lower) &&
    input.lower >= 0 &&
    finite3(input.shoulderWorld.x, input.shoulderWorld.y, input.shoulderWorld.z) &&
    finite3(input.elbowWorld.x, input.elbowWorld.y, input.elbowWorld.z) &&
    finite3(input.handWorld.x, input.handWorld.y, input.handWorld.z) &&
    finite3(input.targetWorld.x, input.targetWorld.y, input.targetWorld.z) &&
    finite3(input.elbowHint.x, input.elbowHint.y, input.elbowHint.z) &&
    finiteQuat(input.upperWorldQuat) &&
    finiteQuat(input.lowerWorldQuat) &&
    finiteQuat(input.upperParentWorldQuat) &&
    finiteQuat(input.lowerParentWorldQuat);
  if (!valid) return guardInvalid(input, out);

  const h = input.h;
  const U = input.upper * h;
  const L = input.lower * h;
  const armLen = U + L;
  const sx = input.shoulderWorld.x;
  const sy = input.shoulderWorld.y;
  const sz = input.shoulderWorld.z;

  if (armLen < 1e-9) return guardInvalid(input, out);

  const eps = Math.max(1e-9, h * 1e-6);
  const minLen = Math.abs(U - L) + eps;
  const maxLen = Math.max(minLen + eps, armLen - eps);

  const hx = input.targetWorld.x - sx;
  const hy = input.targetWorld.y - sy;
  const hz = input.targetWorld.z - sz;
  const rawLen = Math.sqrt(hx * hx + hy * hy + hz * hz);
  const degenerate = rawLen < 1e-9;
  const clampLow = rawLen < minLen;
  const clampHigh = rawLen > maxLen;
  const dist = clamp(rawLen, minLen, maxLen);

  let hnx = 0;
  let hny = 0;
  let hnz = 0;
  if (degenerate) {
    let ux = input.elbowWorld.x - sx;
    let uy = input.elbowWorld.y - sy;
    let uz = input.elbowWorld.z - sz;
    let ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (ul < 1e-9) {
      ux = 0;
      uy = -1;
      uz = 0;
      ul = 1;
    }
    hnx = ux / ul;
    hny = uy / ul;
    hnz = uz / ul;
  } else {
    hnx = hx / rawLen;
    hny = hy / rawLen;
    hnz = hz / rawLen;
  }

  const px = sx + hnx * dist;
  const py = sy + hny * dist;
  const pz = sz + hnz * dist;

  const hintX = input.elbowHint.x;
  const hintY = input.elbowHint.y;
  const hintZ = input.elbowHint.z;
  const hintDot = hintX * hnx + hintY * hny + hintZ * hnz;
  let mx = hintX - hnx * hintDot;
  let my = hintY - hny * hintDot;
  let mz = hintZ - hnz * hintDot;
  let ml = Math.sqrt(mx * mx + my * my + mz * mz);
  if (ml < 1e-9) {
    let ux = input.elbowWorld.x - sx;
    let uy = input.elbowWorld.y - sy;
    let uz = input.elbowWorld.z - sz;
    const ud = ux * hnx + uy * hny + uz * hnz;
    ux -= hnx * ud;
    uy -= hny * ud;
    uz -= hnz * ud;
    ml = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (ml < 1e-9) {
      ux = -hnz;
      uy = 0;
      uz = hnx;
      ml = Math.sqrt(ux * ux + uy * uy + uz * uz);
      if (ml < 1e-9) {
        ux = 1;
        uy = 0;
        uz = 0;
        ml = 1;
      }
    }
    mx = ux / ml;
    my = uy / ml;
    mz = uz / ml;
  } else {
    mx /= ml;
    my /= ml;
    mz /= ml;
  }

  const Pe = (U * U - L * L + dist * dist) / (2 * dist);
  const hSq = Math.max(0, U * U - Pe * Pe);
  const root = Math.sqrt(hSq);
  const xeX = hnx * Pe + mx * root;
  const xeY = hny * Pe + my * root;
  const xeZ = hnz * Pe + mz * root;
  const xeLen = Math.sqrt(xeX * xeX + xeY * xeY + xeZ * xeZ);
  const nx = xeLen > 1e-12 ? xeX / xeLen : hnx;
  const ny = xeLen > 1e-12 ? xeY / xeLen : hny;
  const nz = xeLen > 1e-12 ? xeZ / xeLen : hnz;
  const ex = sx + nx * U;
  const ey = sy + ny * U;
  const ez = sz + nz * U;

  let ux = input.elbowWorld.x - sx;
  let uy = input.elbowWorld.y - sy;
  let uz = input.elbowWorld.z - sz;
  let ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
  if (ul < 1e-9) {
    ux = hnx;
    uy = hny;
    uz = hnz;
    ul = 1;
  }
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const tux = nx;
  const tuy = ny;
  const tuz = nz;

  let lx = input.handWorld.x - input.elbowWorld.x;
  let ly = input.handWorld.y - input.elbowWorld.y;
  let lz = input.handWorld.z - input.elbowWorld.z;
  let ll = Math.sqrt(lx * lx + ly * ly + lz * lz);
  if (ll < 1e-9) {
    lx = hnx;
    ly = hny;
    lz = hnz;
    ll = 1;
  }
  lx /= ll;
  ly /= ll;
  lz /= ll;

  let tlx = px - ex;
  let tly = py - ey;
  let tlz = pz - ez;
  const tll = Math.sqrt(tlx * tlx + tly * tly + tlz * tlz);
  if (tll > 1e-12) {
    tlx /= tll;
    tly /= tll;
    tlz /= tll;
  } else {
    tlx = hnx;
    tly = hny;
    tlz = hnz;
  }

  out.foreArmWorldQuat.setFromUnitVectors(
    out.reachedWorld.set(ux, uy, uz),
    out.elbowWorld.set(tux, tuy, tuz),
  );
  out.upperWorldQuat.copy(out.foreArmWorldQuat).multiply(input.upperWorldQuat);
  out.upperLocalQuat.copy(input.upperParentWorldQuat).invert().multiply(out.upperWorldQuat);

  out.reachedWorld.set(lx, ly, lz).applyQuaternion(out.foreArmWorldQuat);
  out.elbowWorld.set(tlx, tly, tlz);
  out.foreArmLocalQuat.setFromUnitVectors(out.reachedWorld, out.elbowWorld);
  out.foreArmWorldQuat.premultiply(out.foreArmLocalQuat);
  out.foreArmWorldQuat.multiply(input.lowerWorldQuat);
  out.foreArmLocalQuat.copy(input.lowerParentWorldQuat).invert().multiply(out.foreArmWorldQuat);

  out.elbowWorld.set(ex, ey, ez);
  const rx = ex + tlx * L;
  const ry = ey + tly * L;
  const rz = ez + tlz * L;
  out.reachedWorld.set(rx, ry, rz);
  const dx = input.targetWorld.x - rx;
  const dy = input.targetWorld.y - ry;
  const dz = input.targetWorld.z - rz;
  out.residual = Math.sqrt(dx * dx + dy * dy + dz * dz);
  out.extension = dist / h;
  out.clampLow = clampLow;
  out.clampHigh = clampHigh;
  out.degenerate = degenerate;
  out.valid = true;
  return out;
}

export function blendQuat(
  out: Quaternion,
  a: Quaternion,
  b: Quaternion,
  weight: number,
): Quaternion {
  const w = clamp(Number.isFinite(weight) ? weight : 0, 0, 1);
  if (!finiteQuat(a) || !finiteQuat(b)) {
    out.identity();
    return out;
  }
  const ax = a.x;
  const ay = a.y;
  const az = a.z;
  const aw = a.w;
  const bx = b.x;
  const by = b.y;
  const bz = b.z;
  const bw = b.w;
  if (w <= 0) {
    out.set(ax, ay, az, aw);
    return out;
  }
  if (w >= 1) {
    out.set(bx, by, bz, bw);
    return out;
  }
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  let sign = 1;
  if (dot < 0) {
    dot = -dot;
    sign = -1;
  }
  let scale0: number;
  let scale1: number;
  if (1 - dot < 1e-7) {
    scale0 = 1 - w;
    scale1 = w;
  } else {
    const omega = Math.acos(dot > 1 ? 1 : dot);
    const sinOmega = Math.sin(omega);
    scale0 = Math.sin((1 - w) * omega) / sinOmega;
    scale1 = Math.sin(w * omega) / sinOmega;
  }
  const x = ax * scale0 + bx * sign * scale1;
  const y = ay * scale0 + by * sign * scale1;
  const z = az * scale0 + bz * sign * scale1;
  const ww = aw * scale0 + bw * sign * scale1;
  const len = Math.sqrt(x * x + y * y + z * z + ww * ww);
  if (len > 1e-12) out.set(x / len, y / len, z / len, ww / len);
  else out.set(ax, ay, az, aw);
  return out;
}

export function blendVec3(
  out: Vector3,
  a: Vector3,
  b: Vector3,
  weight: number,
): Vector3 {
  const w = clamp(Number.isFinite(weight) ? weight : 0, 0, 1);
  if (
    !finite3(a.x, a.y, a.z) ||
    !finite3(b.x, b.y, b.z)
  ) {
    out.set(0, 0, 0);
    return out;
  }
  out.set(
    a.x + (b.x - a.x) * w,
    a.y + (b.y - a.y) * w,
    a.z + (b.z - a.z) * w,
  );
  return out;
}

export interface HandGrabInput {
  t: number;
  x: number;
  y: number;
  z: number;
  side?: ArmSide;
}

export interface HandGrabOut {
  active: boolean;
  side: ArmSide;
  sideIndex: 0 | 1;
  t: number;
  ease: number;
  fingerCurl: number;
  target: Vector3;
}

export function fillHandGrabTarget(
  out: HandGrabOut,
  input: HandGrabInput,
  params: typeof DEFAULTS = DEFAULTS,
): HandGrabOut {
  const side = normalizeArmSide(input.side);
  out.side = side;
  out.sideIndex = armSideIndex(side);
  if (
    !Number.isFinite(input.t) ||
    !Number.isFinite(input.x) ||
    !Number.isFinite(input.y) ||
    !Number.isFinite(input.z)
  ) {
    out.active = false;
    out.t = 0;
    out.ease = 0;
    out.fingerCurl = 0;
    out.target.set(0, 0, 0);
    return out;
  }
  const easeS = params.grabEaseS > 0 ? params.grabEaseS : 0.35;
  const ease = smoothstep(clamp(input.t, 0, easeS), 0, easeS);
  out.active = true;
  out.t = input.t;
  out.ease = ease;
  out.fingerCurl = params.grabFingerCurl * ease;
  out.target.set(input.x, input.y, input.z);
  return out;
}

export interface PalmSlamInput {
  h: number;
  x: number;
  z: number;
  side?: ArmSide;
  phase?: SlamPhase;
  phaseT?: number;
  lift?: number;
  wristOffset?: Vector3;
  palmNormalWorld?: Vector3;
  handWorldQuat?: Quaternion;
  shoulderWorld?: Vector3;
  chestWorld?: Vector3;
}

export interface PalmSlamOut {
  active: boolean;
  side: ArmSide;
  sideIndex: 0 | 1;
  target: Vector3;
  palmTarget: Vector3;
  lift: number;
  handWorldQuat: Quaternion;
  reachableDist: number;
}

export function fillPalmSlam(
  out: PalmSlamOut,
  input: PalmSlamInput,
  params: typeof DEFAULTS = DEFAULTS,
): PalmSlamOut {
  const side = normalizeArmSide(input.side);
  out.side = side;
  out.sideIndex = armSideIndex(side);
  const valid =
    Number.isFinite(input.h) &&
    input.h > 0 &&
    Number.isFinite(input.x) &&
    Number.isFinite(input.z) &&
    Math.abs(input.x) <= params.worldBoundary &&
    Math.abs(input.z) <= params.worldBoundary;
  if (!valid) {
    out.active = false;
    out.lift = 0;
    out.target.set(0, 0, 0);
    out.palmTarget.set(0, 0, 0);
    out.handWorldQuat.identity();
    out.reachableDist = 0;
    return out;
  }

  const phase = input.phase ?? "hold";
  const u = clamp(Number.isFinite(input.phaseT) ? (input.phaseT as number) : 1, 0, 1);
  // branch-justification: ① 四阶段是 slam 状态机枚举，按阶段把 lift 归一化到 0..1 是核心语义 ② 阶段固定四值 + idle，无配置维度
  let liftNorm: number;
  if (input.lift !== undefined && Number.isFinite(input.lift)) {
    liftNorm = clamp(input.lift, 0, 1);
  } else if (phase === "lift") {
    liftNorm = smoothstep(u, 0, 1);
  } else if (phase === "drop") {
    liftNorm = 1 - smoothstep(u, 0, 1);
  } else if (phase === "recover") {
    liftNorm = smoothstep(u, 0, 1);
  } else {
    liftNorm = 0;
  }

  const height = params.slamLiftHeight * input.h * liftNorm;

  if (
    input.palmNormalWorld &&
    finite3(input.palmNormalWorld.x, input.palmNormalWorld.y, input.palmNormalWorld.z) &&
    input.handWorldQuat &&
    finiteQuat(input.handWorldQuat)
  ) {
    const nlen = Math.sqrt(
      input.palmNormalWorld.x * input.palmNormalWorld.x +
        input.palmNormalWorld.y * input.palmNormalWorld.y +
        input.palmNormalWorld.z * input.palmNormalWorld.z,
    );
    if (nlen > 1e-9) {
      out.handWorldQuat.setFromUnitVectors(
        out.palmTarget.set(
          input.palmNormalWorld.x / nlen,
          input.palmNormalWorld.y / nlen,
          input.palmNormalWorld.z / nlen,
        ),
        out.target.set(0, -1, 0),
      );
      out.handWorldQuat.multiply(input.handWorldQuat);
    } else {
      out.handWorldQuat.copy(input.handWorldQuat);
    }
  } else if (input.handWorldQuat && finiteQuat(input.handWorldQuat)) {
    out.handWorldQuat.copy(input.handWorldQuat);
  } else {
    out.handWorldQuat.identity();
  }

  let ox = 0;
  let oy = 0;
  let oz = 0;
  if (
    input.wristOffset &&
    finite3(input.wristOffset.x, input.wristOffset.y, input.wristOffset.z)
  ) {
    ox = input.wristOffset.x;
    oy = input.wristOffset.y;
    oz = input.wristOffset.z;
  }
  out.lift = height;
  out.palmTarget.set(input.x, height, input.z);
  out.target.set(input.x - ox, height - oy, input.z - oz);
  if (input.shoulderWorld && finite3(input.shoulderWorld.x, input.shoulderWorld.y, input.shoulderWorld.z)) {
    const dx = out.target.x - input.shoulderWorld.x;
    const dy = out.target.y - input.shoulderWorld.y;
    const dz = out.target.z - input.shoulderWorld.z;
    out.reachableDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  } else if (input.chestWorld && finite3(input.chestWorld.x, input.chestWorld.y, input.chestWorld.z)) {
    const dx = out.target.x - input.chestWorld.x;
    const dy = out.target.y - input.chestWorld.y;
    const dz = out.target.z - input.chestWorld.z;
    out.reachableDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  } else {
    out.reachableDist = Math.sqrt(
      input.x * input.x + height * height + input.z * input.z,
    );
  }
  out.active = true;
  return out;
}
