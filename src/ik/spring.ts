import {
  SPRING_ANCHORS,
  SPRING_COLLIDERS,
  SPRING_JOINTS,
  SPRING_SKIRT_CHAINS,
} from "./spring-tables";

export {
  SPRING_ANCHORS,
  SPRING_COLLIDERS,
  SPRING_JOINTS,
  SPRING_SKIRT_CHAINS,
  SPRING_TABLE_META,
} from "./spring-tables";
export const SPRING_JOINT_COUNT = SPRING_JOINTS.length;
export const SPRING_ANCHOR_COUNT = SPRING_ANCHORS.length;
export const SPRING_COLLIDER_COUNT = SPRING_COLLIDERS.length;
export const SPRING_SKIRT_CHAIN_COUNT = SPRING_SKIRT_CHAINS.length;
export const SPRING_COLLISION_COUNT = SPRING_COLLIDER_COUNT + SPRING_ANCHOR_COUNT;
export const SPRING_BONE_COUNT = SPRING_JOINT_COUNT;
export const SPRING_CHAIN_COUNT = SPRING_SKIRT_CHAIN_COUNT;
export const SPRING_BONE_NAMES: string[] = SPRING_JOINTS.map((j) => j.boneName ?? "");
export const SPRING_CHAINS: string[][] = SPRING_SKIRT_CHAINS.map((c) => [...c.retainedNames]);
export const SPRING_CHAIN_START: number[] = [];
for (const chain of SPRING_CHAINS) {
  SPRING_CHAIN_START.push(SPRING_BONE_NAMES.length);
  for (const name of chain) SPRING_BONE_NAMES.push(name);
}

export const SPRING_JOINT_INDEX: Record<string, number> = {};
for (let i = 0; i < SPRING_JOINTS.length; i += 1) SPRING_JOINT_INDEX[SPRING_JOINTS[i].id] = i;

export const SPRING_JOINT_PARENT: Int32Array = new Int32Array(SPRING_JOINT_COUNT);
for (let i = 0; i < SPRING_JOINT_COUNT; i += 1) {
  const j = SPRING_JOINTS[i];
  const pid = j.parentJointId ?? j.repointedParentJointId;
  SPRING_JOINT_PARENT[i] = pid !== null && pid in SPRING_JOINT_INDEX ? SPRING_JOINT_INDEX[pid] : -1;
}

// C1-fix 口径登记：仅记录每个父关节的首个子关节用于继承父尾端（多子父关节如 hair:56×3、hair:481×2 仅有首子继承，其余子关节不继承）。
export const SPRING_CHILD_JOINT: Int32Array = new Int32Array(SPRING_JOINT_COUNT);
SPRING_CHILD_JOINT.fill(-1);
for (let i = 0; i < SPRING_JOINT_COUNT; i += 1) {
  const p = SPRING_JOINT_PARENT[i];
  if (p >= 0 && SPRING_CHILD_JOINT[p] < 0) SPRING_CHILD_JOINT[p] = i;
}

const ZERO_LIMIT: Uint8Array = new Uint8Array(SPRING_JOINT_COUNT);
for (let i = 0; i < SPRING_JOINT_COUNT; i += 1) {
  const j = SPRING_JOINTS[i];
  let zero = true;
  for (let a = 0; a < 3; a += 1) {
    if (j.limitLower[a] !== 0 || j.limitUpper[a] !== 0) zero = false;
  }
  ZERO_LIMIT[i] = zero ? 1 : 0;
}

const SOLVE_ORDER: Int32Array = (() => {
  const n = SPRING_JOINT_COUNT;
  const out: number[] = [];
  const placed = new Uint8Array(n);
  for (let pass = 0; pass < n && out.length < n; pass += 1) {
    let added = 0;
    for (let i = 0; i < n; i += 1) {
      if (placed[i]) continue;
      const p = SPRING_JOINT_PARENT[i];
      if (p < 0 || placed[p]) {
        placed[i] = 1;
        out.push(i);
        added += 1;
      }
    }
    if (!added) break;
  }
  for (let i = 0; i < n; i += 1) if (!placed[i]) out.push(i);
  return Int32Array.from(out);
})();

function writeChangeQ(
  st: SpringState,
  i: number,
  ifx: number, ify: number, ifz: number, ifw: number,
  fnx: number, fny: number, fnz: number, fnw: number,
  odx: number, ody: number, odz: number, odw: number,
  ndx: number, ndy: number, ndz: number, ndw: number,
): void {
  const ox = ifw * odx + ifx * odw + ify * odz - ifz * ody;
  const oy = ifw * ody - ifx * odz + ify * odw + ifz * odx;
  const oz = ifw * odz + ifx * ody - ify * odx + ifz * odw;
  const ow = ifw * odw - ifx * odx - ify * ody - ifz * odz;
  const wx = fnw * ndx + fnx * ndw + fny * ndz - fnz * ndy;
  const wy = fnw * ndy - fnx * ndz + fny * ndw + fnz * ndx;
  const wz = fnw * ndz + fnx * ndy - fny * ndx + fnz * ndw;
  const ww = fnw * ndw - fnx * ndx - fny * ndy - fnz * ndz;
  const o4 = i * 4;
  st.changeQ[o4] = -ww * ox + wx * ow - wy * oz + wz * oy;
  st.changeQ[o4 + 1] = -ww * oy + wx * oz + wy * ow - wz * ox;
  st.changeQ[o4 + 2] = -ww * oz - wx * oy + wy * ox + wz * ow;
  st.changeQ[o4 + 3] = ww * ow + wx * ox + wy * oy + wz * oz;
}

// C1-fix 🟡2 口径登记：本求解器是近似/非 MMD 刚体等价，不是原版 VRMSpringBone 逐式搬运（逐项差异表见 README「弹簧求解器口径差异」与 report C1-fix）：
// 1) 阻尼/刚度/重力：原版 delta *= (1 - dragForce)、stiffness * delta、gravityPower * delta；
//    本实现 dt 修正指数 retention = exp(-dragForce * dampingRate * dt)、alpha = 1 - exp(-stiffness * stiffnessRate * dt)、
//    gStep = gravityPower * gravityScale * len * dt^2（默认 dampingRate=15 / stiffnessRate=0.05 / gravityScale=9.8）。
// 2) joint.hitRadius 保留在表内但求解器未读取；碰撞使用 collider width/height/depth/radius。
// 3) 无 center 变换；无逐关节 colliderGroups：34 collider + 4 anchor 展平为 38 项单列表，对所有关节统一作用。
// 4) 附加：Euler XYZ 角限位（maxAngle 只统计 |ex|/|ez|，不含 Y）、零限位关节跳过、线性 50 / 角速度 30 限速、
//    dirty/scope skip 优化、box collider (shape=1)。
// 5) 无 MMD 刚体物理引擎动力学；尾端为固定骨长 Verlet 近似。
const DEFAULT_GRAVITY_SCALE = 9.8;
const DEFAULT_DAMPING_RATE = 15;
const DEFAULT_STIFFNESS_RATE = 0.05;
const MAX_SUBSTEP_DT = 1 / 30;
const DEFAULT_MAX_LINEAR_SPEED = 50;
const DEFAULT_MAX_ANGULAR_SPEED = 30;
const DELTA_DIRTY_EPS = 1e-5;

export interface SpringMetrics {
  ticks: number;
  writeBacks: number;
  skippedWrites: number;
  totalWrites: number;
  totalSkipped: number;
  skippedScope: number;
  totalSkippedScope: number;
  limiterLinear: number;
  limiterAngular: number;
  totalLimiterLinear: number;
  totalLimiterAngular: number;
  maxLinearSpeed: number;
  maxAngularSpeed: number;
  maxAppliedLinearSpeed: number;
  maxAppliedAngularSpeed: number;
  maxDeltaAngle: number;
  activeJoints: number;
  limiterLastLinearScale: number;
  limiterLastAngularScale: number;
}

export interface SpringState {
  offsets: Float32Array;
  maxAngle: number;
  tail: Float32Array;
  prevTail: Float32Array;
  prevHead: Float32Array;
  prevFrame: Float32Array;
  changeQ: Float32Array;
  delta: Float32Array;
  restDir: Float32Array;
  restLen: Float32Array;
  init: Uint8Array;
  dirty: Uint8Array;
  initialized: boolean;
  metrics: SpringMetrics;
}

export interface SpringTickOptions {
  unitScale?: number;
  colliderPos?: Float32Array;
  colliderQuat?: Float32Array;
  colliderScale?: number;
  gravityScale?: number;
  dampingRate?: number;
  stiffnessRate?: number;
  maxLinearSpeed?: number;
  maxAngularSpeed?: number;
  jointIndices?: ArrayLike<number>;
}

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function newMetrics(): SpringMetrics {
  return {
    ticks: 0,
    writeBacks: 0,
    skippedWrites: 0,
    totalWrites: 0,
    totalSkipped: 0,
    skippedScope: 0,
    totalSkippedScope: 0,
    limiterLinear: 0,
    limiterAngular: 0,
    totalLimiterLinear: 0,
    totalLimiterAngular: 0,
    maxLinearSpeed: 0,
    maxAngularSpeed: 0,
    maxAppliedLinearSpeed: 0,
    maxAppliedAngularSpeed: 0,
    maxDeltaAngle: 0,
    activeJoints: 0,
    limiterLastLinearScale: 1,
    limiterLastAngularScale: 1,
  };
}

export function createSpringState(): SpringState {
  const n = SPRING_JOINT_COUNT;
  const restDir = new Float32Array(n * 3);
  const restLen = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    restDir[i * 3 + 1] = 1;
    restLen[i] = 0.05;
  }
  const st: SpringState = {
    offsets: new Float32Array(n * 2),
    maxAngle: 0,
    tail: new Float32Array(n * 3),
    prevTail: new Float32Array(n * 3),
    prevHead: new Float32Array(n * 3),
    prevFrame: new Float32Array(n * 4),
    changeQ: new Float32Array(n * 4),
    delta: new Float32Array(n * 4),
    restDir,
    restLen,
    init: new Uint8Array(n),
    dirty: new Uint8Array(n),
    initialized: false,
    metrics: newMetrics(),
  };
  for (let i = 0; i < n; i += 1) {
    st.delta[i * 4 + 3] = 1;
    st.prevFrame[i * 4 + 3] = 1;
    st.changeQ[i * 4 + 3] = 1;
  }
  return st;
}

export function resetSpringState(st: SpringState): void {
  st.offsets.fill(0);
  st.maxAngle = 0;
  st.init.fill(0);
  st.dirty.fill(0);
  st.tail.fill(0);
  st.prevTail.fill(0);
  st.prevHead.fill(0);
  st.prevFrame.fill(0);
  const n = SPRING_JOINT_COUNT;
  for (let i = 0; i < n; i += 1) {
    st.delta[i * 4] = 0;
    st.delta[i * 4 + 1] = 0;
    st.delta[i * 4 + 2] = 0;
    st.delta[i * 4 + 3] = 1;
    st.prevFrame[i * 4 + 3] = 1;
  }
  st.initialized = false;
  st.metrics = newMetrics();
}

export function setSpringRestGeometry(
  st: SpringState,
  index: number,
  length: number,
  dirX: number,
  dirY: number,
  dirZ: number,
): void {
  if (index < 0 || index >= SPRING_JOINT_COUNT) return;
  let x = finiteOr(dirX, 0);
  let y = finiteOr(dirY, 1);
  let z = finiteOr(dirZ, 0);
  const l = Math.hypot(x, y, z);
  if (!(l > 1e-9)) {
    x = 0;
    y = 1;
    z = 0;
  } else {
    x /= l;
    y /= l;
    z /= l;
  }
  st.restDir[index * 3] = x;
  st.restDir[index * 3 + 1] = y;
  st.restDir[index * 3 + 2] = z;
  st.restLen[index] = Number.isFinite(length) && length > 1e-4 ? length : 0.05;
}

export function tickSpring(
  st: SpringState,
  heads: Float32Array,
  frames: Float32Array,
  dtRaw: number,
  options: SpringTickOptions = {},
): void {
  const n = SPRING_JOINT_COUNT;
  if (!Number.isFinite(dtRaw) || dtRaw <= 0) return;
  if (!heads || !frames || heads.length < n * 3 || frames.length < n * 4) return;
  const dt = Math.min(dtRaw, MAX_SUBSTEP_DT);

  const unitScaleRaw = finiteOr(options.unitScale ?? 1, 1);
  const unitScale = unitScaleRaw > 0 ? unitScaleRaw : 1;
  const gravityScale = Math.max(0, finiteOr(options.gravityScale ?? DEFAULT_GRAVITY_SCALE, DEFAULT_GRAVITY_SCALE));
  const dampingRate = Math.max(0, finiteOr(options.dampingRate ?? DEFAULT_DAMPING_RATE, DEFAULT_DAMPING_RATE));
  const stiffnessRate = Math.max(0, finiteOr(options.stiffnessRate ?? DEFAULT_STIFFNESS_RATE, DEFAULT_STIFFNESS_RATE));
  const maxLinear = Math.max(0, finiteOr(options.maxLinearSpeed ?? DEFAULT_MAX_LINEAR_SPEED, DEFAULT_MAX_LINEAR_SPEED));
  const maxAngular = Math.max(0, finiteOr(options.maxAngularSpeed ?? DEFAULT_MAX_ANGULAR_SPEED, DEFAULT_MAX_ANGULAR_SPEED));
  const colliderPos = options.colliderPos;
  const colliderQuat = options.colliderQuat;
  const colliderScaleRaw = finiteOr(options.colliderScale ?? 1, 1);
  const colliderScale = colliderScaleRaw > 0 ? colliderScaleRaw : 1;
  const hasColliders =
    !!colliderPos &&
    !!colliderQuat &&
    colliderPos.length >= SPRING_COLLISION_COUNT * 3 &&
    colliderQuat.length >= SPRING_COLLISION_COUNT * 4;

  const metrics = st.metrics;
  metrics.ticks += 1;
  metrics.writeBacks = 0;
  metrics.skippedWrites = 0;
  metrics.skippedScope = 0;
  metrics.limiterLinear = 0;
  metrics.limiterAngular = 0;
  metrics.maxLinearSpeed = 0;
  metrics.maxAngularSpeed = 0;
  metrics.maxAppliedLinearSpeed = 0;
  metrics.maxAppliedAngularSpeed = 0;
  metrics.maxDeltaAngle = 0;
  metrics.activeJoints = 0;
  metrics.limiterLastLinearScale = 1;
  metrics.limiterLastAngularScale = 1;
  st.maxAngle = 0;
  st.initialized = true;

  const jointIndices = options.jointIndices;
  const count = jointIndices ? Math.min(jointIndices.length, n) : n;
  for (let k = 0; k < count; k += 1) {
    const i = jointIndices ? jointIndices[k] : SOLVE_ORDER[k];
    if (!(i >= 0 && i < n)) continue;
    const joint = SPRING_JOINTS[i];
    const o3 = i * 3;
    const o4 = i * 4;
    const o2 = i * 2;

    let hx = heads[o3];
    let hy = heads[o3 + 1];
    let hz = heads[o3 + 2];
    if (!Number.isFinite(hx) || !Number.isFinite(hy) || !Number.isFinite(hz)) {
      hx = st.prevHead[o3];
      hy = st.prevHead[o3 + 1];
      hz = st.prevHead[o3 + 2];
      if (!Number.isFinite(hx) || !Number.isFinite(hy) || !Number.isFinite(hz)) {
        hx = 0;
        hy = 0;
        hz = 0;
      }
    }
    let fx = frames[o4];
    let fy = frames[o4 + 1];
    let fz = frames[o4 + 2];
    let fw = frames[o4 + 3];
    let fn = fx * fx + fy * fy + fz * fz + fw * fw;
    if (!(fn > 1e-12) || !Number.isFinite(fn)) {
      fx = 0;
      fy = 0;
      fz = 0;
      fw = 1;
      fn = 1;
    } else if (Math.abs(fn - 1) > 1e-6) {
      const inv = 1 / Math.sqrt(fn);
      fx *= inv;
      fy *= inv;
      fz *= inv;
      fw *= inv;
    }
    const ifx = fx;
    const ify = fy;
    const ifz = fz;
    const ifw = fw;
    const parentJoint = SPRING_JOINT_PARENT[i];
    if (parentJoint >= 0) {
      const po4 = parentJoint * 4;
      const cqx = st.changeQ[po4];
      const cqy = st.changeQ[po4 + 1];
      const cqz = st.changeQ[po4 + 2];
      const cqw = st.changeQ[po4 + 3];
      const nfx = cqw * fx + cqx * fw + cqy * fz - cqz * fy;
      const nfy = cqw * fy - cqx * fz + cqy * fw + cqz * fx;
      const nfz = cqw * fz + cqx * fy - cqy * fx + cqz * fw;
      const nfw = cqw * fw - cqx * fx - cqy * fy - cqz * fz;
      const nfn = Math.hypot(nfx, nfy, nfz, nfw);
      if (nfn > 1e-9 && Number.isFinite(nfn)) {
        fx = nfx / nfn;
        fy = nfy / nfn;
        fz = nfz / nfn;
        fw = nfw / nfn;
      }
      if (SPRING_CHILD_JOINT[parentJoint] === i) {
        const po3 = parentJoint * 3;
        const phx = st.tail[po3];
        const phy = st.tail[po3 + 1];
        const phz = st.tail[po3 + 2];
        if (Number.isFinite(phx) && Number.isFinite(phy) && Number.isFinite(phz)) {
          hx = phx;
          hy = phy;
          hz = phz;
        }
      }
    }

    let rdx = st.restDir[o3];
    let rdy = st.restDir[o3 + 1];
    let rdz = st.restDir[o3 + 2];
    const rdl = Math.hypot(rdx, rdy, rdz);
    if (!(rdl > 1e-9) || !Number.isFinite(rdl)) {
      rdx = 0;
      rdy = 1;
      rdz = 0;
    } else if (Math.abs(rdl - 1) > 1e-6) {
      rdx /= rdl;
      rdy /= rdl;
      rdz /= rdl;
    }
    const lenBase = st.restLen[i];
    const len = Math.max(1e-4, (Number.isFinite(lenBase) ? lenBase : 0.05) * unitScale);

    const t1x = 2 * (fy * rdz - fz * rdy);
    const t1y = 2 * (fz * rdx - fx * rdz);
    const t1z = 2 * (fx * rdy - fy * rdx);
    const rwx = rdx + fw * t1x + (fy * t1z - fz * t1y);
    const rwy = rdy + fw * t1y + (fz * t1x - fx * t1z);
    const rwz = rdz + fw * t1z + (fx * t1y - fy * t1x);

    if (st.init[i] === 0) {
      const idox = st.delta[o4];
      const idoy = st.delta[o4 + 1];
      const idoz = st.delta[o4 + 2];
      const idow = st.delta[o4 + 3];
      st.init[i] = 1;
      st.tail[o3] = hx + rwx * len;
      st.tail[o3 + 1] = hy + rwy * len;
      st.tail[o3 + 2] = hz + rwz * len;
      st.prevTail[o3] = st.tail[o3];
      st.prevTail[o3 + 1] = st.tail[o3 + 1];
      st.prevTail[o3 + 2] = st.tail[o3 + 2];
      st.prevHead[o3] = hx;
      st.prevHead[o3 + 1] = hy;
      st.prevHead[o3 + 2] = hz;
      st.prevFrame[o4] = fx;
      st.prevFrame[o4 + 1] = fy;
      st.prevFrame[o4 + 2] = fz;
      st.prevFrame[o4 + 3] = fw;
      st.delta[o4] = 0;
      st.delta[o4 + 1] = 0;
      st.delta[o4 + 2] = 0;
      st.delta[o4 + 3] = 1;
      st.dirty[i] = 1;
      st.offsets[o2] = 0;
      st.offsets[o2 + 1] = 0;
      writeChangeQ(st, i, ifx, ify, ifz, ifw, fx, fy, fz, fw, idox, idoy, idoz, idow, 0, 0, 0, 1);
      metrics.activeJoints += 1;
      continue;
    }

    const oldTx = st.tail[o3];
    const oldTy = st.tail[o3 + 1];
    const oldTz = st.tail[o3 + 2];
    const oldPx = st.prevTail[o3];
    const oldPy = st.prevTail[o3 + 1];
    const oldPz = st.prevTail[o3 + 2];
    const oldDx = st.delta[o4];
    const oldDy = st.delta[o4 + 1];
    const oldDz = st.delta[o4 + 2];
    const oldDw = st.delta[o4 + 3];

    // C1-fix 🟡2：零限位关节（全轴 limit=0）直接冻结/跳过，属近似求解器附加约束，非原版 VRMSpringBone 行为。
    if (ZERO_LIMIT[i] === 1) {
      const changed = Math.abs(oldDw) < 1 - 1e-7;
      st.tail[o3] = hx + rwx * len;
      st.tail[o3 + 1] = hy + rwy * len;
      st.tail[o3 + 2] = hz + rwz * len;
      st.prevTail[o3] = st.tail[o3];
      st.prevTail[o3 + 1] = st.tail[o3 + 1];
      st.prevTail[o3 + 2] = st.tail[o3 + 2];
      st.prevHead[o3] = hx;
      st.prevHead[o3 + 1] = hy;
      st.prevHead[o3 + 2] = hz;
      st.prevFrame[o4] = fx;
      st.prevFrame[o4 + 1] = fy;
      st.prevFrame[o4 + 2] = fz;
      st.prevFrame[o4 + 3] = fw;
      st.delta[o4] = 0;
      st.delta[o4 + 1] = 0;
      st.delta[o4 + 2] = 0;
      st.delta[o4 + 3] = 1;
      st.dirty[i] = changed ? 1 : 0;
      st.offsets[o2] = 0;
      st.offsets[o2 + 1] = 0;
      writeChangeQ(st, i, ifx, ify, ifz, ifw, fx, fy, fz, fw, 0, 0, 0, 1, 0, 0, 0, 1);
      metrics.skippedScope += 1;
      metrics.totalSkippedScope += 1;
      continue;
    }

    const hdx = hx - st.prevHead[o3];
    const hdy = hy - st.prevHead[o3 + 1];
    const hdz = hz - st.prevHead[o3 + 2];
    const headMove2 = hdx * hdx + hdy * hdy + hdz * hdz;
    const fdot =
      fx * st.prevFrame[o4] +
      fy * st.prevFrame[o4 + 1] +
      fz * st.prevFrame[o4 + 2] +
      fw * st.prevFrame[o4 + 3];
    const frameStable = fdot > 1 - 1e-11;
    const velX = oldTx - oldPx;
    const velY = oldTy - oldPy;
    const velZ = oldTz - oldPz;
    const vel2 = velX * velX + velY * velY + velZ * velZ;
    const desX = hx + rwx * len;
    const desY = hy + rwy * len;
    const desZ = hz + rwz * len;
    const defX = oldTx - desX;
    const defY = oldTy - desY;
    const defZ = oldTz - desZ;
    const def2 = defX * defX + defY * defY + defZ * defZ;
    if (
      headMove2 < 1e-14 &&
      frameStable &&
      vel2 < 1e-14 &&
      st.dirty[i] === 0
    ) {
      st.prevTail[o3] = oldTx;
      st.prevTail[o3 + 1] = oldTy;
      st.prevTail[o3 + 2] = oldTz;
      st.prevHead[o3] = hx;
      st.prevHead[o3 + 1] = hy;
      st.prevHead[o3 + 2] = hz;
      st.prevFrame[o4] = fx;
      st.prevFrame[o4 + 1] = fy;
      st.prevFrame[o4 + 2] = fz;
      st.prevFrame[o4 + 3] = fw;
      st.dirty[i] = 0;
      st.offsets[o2] = 0;
      st.offsets[o2 + 1] = 0;
      metrics.skippedScope += 1;
      metrics.totalSkippedScope += 1;
      continue;
    }

    let gdx = joint.gravityDir[0];
    let gdy = joint.gravityDir[1];
    let gdz = joint.gravityDir[2];
    const gl = Math.hypot(gdx, gdy, gdz);
    if (!(gl > 1e-9) || !Number.isFinite(gl)) {
      gdx = 0;
      gdy = -1;
      gdz = 0;
    } else {
      gdx /= gl;
      gdy /= gl;
      gdz /= gl;
    }

    // C1-fix 🟡2：碰撞使用展平 38 项单列表（34 collider + 4 anchor）的 collider 形状尺寸，未读取 joint.hitRadius，无 center 变换与逐关节 colliderGroups。
    const retention = Math.exp(-joint.dragForce * dampingRate * dt);
    let nx = oldTx + velX * retention;
    let ny = oldTy + velY * retention;
    let nz = oldTz + velZ * retention;

    const gStep = joint.gravityPower * gravityScale * len * dt * dt;
    nx += gdx * gStep;
    ny += gdy * gStep;
    nz += gdz * gStep;

    if (joint.stiffness > 0) {
      const alpha = 1 - Math.exp(-joint.stiffness * stiffnessRate * dt);
      nx += (desX - nx) * alpha;
      ny += (desY - ny) * alpha;
      nz += (desZ - nz) * alpha;
    }

    let ddx = nx - hx;
    let ddy = ny - hy;
    let ddz = nz - hz;
    let dl = Math.hypot(ddx, ddy, ddz);
    if (!(dl > 1e-9) || !Number.isFinite(dl)) {
      ddx = rwx;
      ddy = rwy;
      ddz = rwz;
    } else {
      const s = len / dl;
      ddx *= s;
      ddy *= s;
      ddz *= s;
    }
    nx = hx + ddx;
    ny = hy + ddy;
    nz = hz + ddz;

    if (hasColliders && colliderPos && colliderQuat) {
      for (let k = 0; k < SPRING_COLLISION_COUNT; k += 1) {
        let shape = 0;
        let width = 0;
        let height = 0;
        let depth = 0;
        if (k < SPRING_COLLIDER_COUNT) {
          const c = SPRING_COLLIDERS[k];
          shape = c.shape;
          width = c.width;
          height = c.height;
          depth = c.depth;
        } else {
          const a = SPRING_ANCHORS[k - SPRING_COLLIDER_COUNT];
          shape = a.shape;
          width = a.width;
          height = a.height;
          depth = a.depth;
        }
        const ck3 = k * 3;
        const ck4 = k * 4;
        const cx = colliderPos[ck3];
        const cy = colliderPos[ck3 + 1];
        const cz = colliderPos[ck3 + 2];
        let qx = colliderQuat[ck4];
        let qy = colliderQuat[ck4 + 1];
        let qz = colliderQuat[ck4 + 2];
        let qw = colliderQuat[ck4 + 3];
        if (
          !Number.isFinite(cx) ||
          !Number.isFinite(cy) ||
          !Number.isFinite(cz) ||
          !Number.isFinite(qx) ||
          !Number.isFinite(qy) ||
          !Number.isFinite(qz) ||
          !Number.isFinite(qw)
        ) {
          continue;
        }
        const qn = Math.hypot(qx, qy, qz, qw);
        if (!(qn > 1e-9)) {
          qx = 0;
          qy = 0;
          qz = 0;
          qw = 1;
        } else if (Math.abs(qn - 1) > 1e-6) {
          qx /= qn;
          qy /= qn;
          qz /= qn;
          qw /= qn;
        }
        if (shape === 0) {
          const radius = Math.max(width * colliderScale, 1e-4);
          const ox = nx - cx;
          const oy = ny - cy;
          const oz = nz - cz;
          const d2 = ox * ox + oy * oy + oz * oz;
          if (d2 < radius * radius) {
            if (d2 > 1e-12) {
              const inv = radius / Math.sqrt(d2);
              nx = cx + ox * inv;
              ny = cy + oy * inv;
              nz = cz + oz * inv;
            } else {
              nx = cx + radius;
              ny = cy;
              nz = cz;
            }
          }
        } else if (shape === 2) {
          const radius = Math.max(width * colliderScale, 1e-4);
          const halfSeg = Math.max(0, height * colliderScale * 0.5 - radius);
          const ax = 2 * (qx * qy - qw * qz);
          const ay = 1 - 2 * (qx * qx + qz * qz);
          const az = 2 * (qy * qz + qw * qx);
          const p0x = cx - ax * halfSeg;
          const p0y = cy - ay * halfSeg;
          const p0z = cz - az * halfSeg;
          let t = (nx - p0x) * ax + (ny - p0y) * ay + (nz - p0z) * az;
          t = clampNum(t, 0, 2 * halfSeg);
          const ex = nx - (p0x + ax * t);
          const ey = ny - (p0y + ay * t);
          const ez = nz - (p0z + az * t);
          const d2 = ex * ex + ey * ey + ez * ez;
          if (d2 < radius * radius) {
            if (d2 > 1e-12) {
              const inv = radius / Math.sqrt(d2);
              nx = p0x + ax * t + ex * inv;
              ny = p0y + ay * t + ey * inv;
              nz = p0z + az * t + ez * inv;
            } else {
              nx = p0x + ax * t + radius;
              ny = p0y + ay * t;
              nz = p0z + az * t;
            }
          }
        } else {
          const hx2 = Math.max(width * colliderScale * 0.5, 1e-4);
          const hy2 = Math.max(height * colliderScale * 0.5, 1e-4);
          const hz2 = Math.max(depth * colliderScale * 0.5, 1e-4);
          const ix = -qx;
          const iy = -qy;
          const iz = -qz;
          const px = nx - cx;
          const py = ny - cy;
          const pz = nz - cz;
          const it1x = 2 * (iy * pz - iz * py);
          const it1y = 2 * (iz * px - ix * pz);
          const it1z = 2 * (ix * py - iy * px);
          let lx = px + qw * it1x + (iy * it1z - iz * it1y);
          let ly = py + qw * it1y + (iz * it1x - ix * it1z);
          let lz = pz + qw * it1z + (ix * it1y - iy * it1x);
          if (Math.abs(lx) < hx2 && Math.abs(ly) < hy2 && Math.abs(lz) < hz2) {
            const dxp = hx2 - lx;
            const dxn = hx2 + lx;
            const dyp = hy2 - ly;
            const dyn = hy2 + ly;
            const dzp = hz2 - lz;
            const dzn = hz2 + lz;
            let best = dxp;
            let axis = 0;
            let sign = 1;
            if (dxn < best) { best = dxn; axis = 0; sign = -1; }
            if (dyp < best) { best = dyp; axis = 1; sign = 1; }
            if (dyn < best) { best = dyn; axis = 1; sign = -1; }
            if (dzp < best) { best = dzp; axis = 2; sign = 1; }
            if (dzn < best) { best = dzn; axis = 2; sign = -1; }
            if (axis === 0) lx = sign * hx2;
            else if (axis === 1) ly = sign * hy2;
            else lz = sign * hz2;
            const rt1x = 2 * (qy * lz - qz * ly);
            const rt1y = 2 * (qz * lx - qx * lz);
            const rt1z = 2 * (qx * ly - qy * lx);
            nx = cx + lx + qw * rt1x + (qy * rt1z - qz * rt1y);
            ny = cy + ly + qw * rt1y + (qz * rt1x - qx * rt1z);
            nz = cz + lz + qw * rt1z + (qx * rt1y - qy * rt1x);
          }
        }
      }
    }

    const prevRelX = oldTx - st.prevHead[o3];
    const prevRelY = oldTy - st.prevHead[o3 + 1];
    const prevRelZ = oldTz - st.prevHead[o3 + 2];
    let crx = nx - hx;
    let cry = ny - hy;
    let crz = nz - hz;
    const crl = Math.hypot(crx, cry, crz);
    if (crl > 1e-9 && Number.isFinite(crl)) {
      const s = len / crl;
      crx *= s;
      cry *= s;
      crz *= s;
    } else {
      crx = prevRelX;
      cry = prevRelY;
      crz = prevRelZ;
    }
    const relStepX = crx - prevRelX;
    const relStepY = cry - prevRelY;
    const relStepZ = crz - prevRelZ;
    const stepLen = Math.hypot(relStepX, relStepY, relStepZ);
    const rawLinearSpeed = stepLen / dt;
    if (rawLinearSpeed > metrics.maxLinearSpeed) metrics.maxLinearSpeed = rawLinearSpeed;
    if (rawLinearSpeed > maxLinear && stepLen > 1e-12) {
      const maxStep = maxLinear * dt;
      const pl = Math.hypot(prevRelX, prevRelY, prevRelZ);
      let f = maxStep / stepLen;
      if (pl > 1e-9) {
        const ux = prevRelX / pl;
        const uy = prevRelY / pl;
        const uz = prevRelZ / pl;
        const vx = crx / len;
        const vy = cry / len;
        const vz = crz / len;
        const dot = clampNum(ux * vx + uy * vy + uz * vz, -1, 1);
        const angle = Math.acos(dot);
        const targetAngle = 2 * Math.asin(clampNum(maxStep / (2 * len), 0, 1));
        f = angle > 1e-9 ? Math.min(1, targetAngle / angle) : 0;
        let sx: number;
        let sy: number;
        let sz: number;
        if (angle < 1e-6 || Math.abs(dot) > 0.9995) {
          sx = ux + (vx - ux) * f;
          sy = uy + (vy - uy) * f;
          sz = uz + (vz - uz) * f;
        } else {
          const sinA = Math.sin(angle);
          const w1 = Math.sin((1 - f) * angle) / sinA;
          const w2 = Math.sin(f * angle) / sinA;
          sx = ux * w1 + vx * w2;
          sy = uy * w1 + vy * w2;
          sz = uz * w1 + vz * w2;
        }
        const sn = Math.hypot(sx, sy, sz);
        if (sn > 1e-9) {
          sx /= sn;
          sy /= sn;
          sz /= sn;
        } else {
          sx = ux;
          sy = uy;
          sz = uz;
        }
        crx = sx * len;
        cry = sy * len;
        crz = sz * len;
      } else {
        crx = prevRelX + relStepX * f;
        cry = prevRelY + relStepY * f;
        crz = prevRelZ + relStepZ * f;
        const cl = Math.hypot(crx, cry, crz);
        if (cl > 1e-9) {
          const s = len / cl;
          crx *= s;
          cry *= s;
          crz *= s;
        } else {
          crx = prevRelX;
          cry = prevRelY;
          crz = prevRelZ;
        }
      }
      nx = hx + crx;
      ny = hy + cry;
      nz = hz + crz;
      metrics.limiterLinear += 1;
      metrics.totalLimiterLinear += 1;
      if (f < metrics.limiterLastLinearScale) metrics.limiterLastLinearScale = f;
    } else {
      nx = hx + crx;
      ny = hy + cry;
      nz = hz + crz;
    }

    ddx = nx - hx;
    ddy = ny - hy;
    ddz = nz - hz;
    dl = Math.hypot(ddx, ddy, ddz);
    if (!(dl > 1e-9) || !Number.isFinite(dl)) {
      ddx = rwx;
      ddy = rwy;
      ddz = rwz;
    } else {
      ddx /= dl;
      ddy /= dl;
      ddz /= dl;
    }

    const dot = rwx * ddx + rwy * ddy + rwz * ddz;
    let qwx = 0;
    let qwy = 0;
    let qwz = 0;
    let qww = 1;
    if (dot > 1 - 1e-9) {
      qwx = 0;
      qwy = 0;
      qwz = 0;
      qww = 1;
    } else if (dot < -1 + 1e-9) {
      let px = 0;
      let py = 0;
      let pz = 0;
      if (Math.abs(rwx) < 0.9) {
        py = rwz;
        pz = -rwy;
      } else {
        px = -rwz;
        pz = rwx;
      }
      const pl = Math.hypot(px, py, pz);
      if (pl > 1e-9) {
        qwx = px / pl;
        qwy = py / pl;
        qwz = pz / pl;
        qww = 0;
      }
    } else {
      qwx = rwy * ddz - rwz * ddy;
      qwy = rwz * ddx - rwx * ddz;
      qwz = rwx * ddy - rwy * ddx;
      qww = 1 + dot;
      const ql = Math.hypot(qwx, qwy, qwz, qww);
      if (ql > 1e-9) {
        const inv = 1 / ql;
        qwx *= inv;
        qwy *= inv;
        qwz *= inv;
        qww *= inv;
      }
    }

    const tqx = qww * fx + qwx * fw + qwy * fz - qwz * fy;
    const tqy = qww * fy - qwx * fz + qwy * fw + qwz * fx;
    const tqz = qww * fz + qwx * fy - qwy * fx + qwz * fw;
    const tqw = qww * fw - qwx * fx - qwy * fy - qwz * fz;
    let dlx = fw * tqx - fx * tqw - fy * tqz + fz * tqy;
    let dly = fw * tqy + fx * tqz - fy * tqw - fz * tqx;
    let dlz = fw * tqz - fx * tqy + fy * tqx - fz * tqw;
    let dlw = fw * tqw + fx * tqx + fy * tqy + fz * tqz;
    const dln = Math.hypot(dlx, dly, dlz, dlw);
    if (dln > 1e-9 && Number.isFinite(dln)) {
      const inv = 1 / dln;
      dlx *= inv;
      dly *= inv;
      dlz *= inv;
      dlw *= inv;
    } else {
      dlx = 0;
      dly = 0;
      dlz = 0;
      dlw = 1;
    }

    const m11 = 1 - 2 * (dly * dly + dlz * dlz);
    const m12 = 2 * (dlx * dly - dlz * dlw);
    const m13 = 2 * (dlx * dlz + dly * dlw);
    const m22 = 1 - 2 * (dlx * dlx + dlz * dlz);
    const m23 = 2 * (dly * dlz - dlx * dlw);
    const m32 = 2 * (dly * dlz + dlx * dlw);
    const m33 = 1 - 2 * (dlx * dlx + dly * dly);
    let ey = Math.asin(clampNum(m13, -1, 1));
    let ex: number;
    let ez: number;
    if (Math.abs(m13) < 0.9999999) {
      ex = Math.atan2(-m23, m33);
      ez = Math.atan2(-m12, m11);
    } else {
      ex = Math.atan2(m32, m22);
      ez = 0;
    }
    ex = clampNum(ex, joint.limitLower[0], joint.limitUpper[0]);
    ey = clampNum(ey, joint.limitLower[1], joint.limitUpper[1]);
    ez = clampNum(ez, joint.limitLower[2], joint.limitUpper[2]);

    const c1 = Math.cos(ex * 0.5);
    const s1 = Math.sin(ex * 0.5);
    const c2 = Math.cos(ey * 0.5);
    const s2 = Math.sin(ey * 0.5);
    const c3 = Math.cos(ez * 0.5);
    const s3 = Math.sin(ez * 0.5);
    dlx = s1 * c2 * c3 + c1 * s2 * s3;
    dly = c1 * s2 * c3 - s1 * c2 * s3;
    dlz = c1 * c2 * s3 + s1 * s2 * c3;
    dlw = c1 * c2 * c3 - s1 * s2 * s3;

    const oldDot = oldDx * dlx + oldDy * dly + oldDz * dlz + oldDw * dlw;
    const oldAngle = 2 * Math.acos(clampNum(Math.abs(oldDot), 0, 1));
    if (oldAngle > metrics.maxDeltaAngle) metrics.maxDeltaAngle = oldAngle;
    const angularSpeed = oldAngle / dt;
    if (angularSpeed > metrics.maxAngularSpeed) metrics.maxAngularSpeed = angularSpeed;
    if (angularSpeed > maxAngular && oldAngle > 1e-12) {
      const t = (maxAngular * dt) / oldAngle;
      let ndx = dlx;
      let ndy = dly;
      let ndz = dlz;
      let ndw = dlw;
      let ndot = oldDot;
      if (ndot < 0) {
        ndx = -ndx;
        ndy = -ndy;
        ndz = -ndz;
        ndw = -ndw;
        ndot = -ndot;
      }
      let sx: number;
      let sy: number;
      let sz: number;
      let sw: number;
      if (ndot > 0.9995) {
        sx = oldDx + (ndx - oldDx) * t;
        sy = oldDy + (ndy - oldDy) * t;
        sz = oldDz + (ndz - oldDz) * t;
        sw = oldDw + (ndw - oldDw) * t;
        const sl = Math.hypot(sx, sy, sz, sw);
        if (sl > 1e-9) {
          sx /= sl;
          sy /= sl;
          sz /= sl;
          sw /= sl;
        } else {
          sx = oldDx;
          sy = oldDy;
          sz = oldDz;
          sw = oldDw;
        }
      } else {
        const theta = Math.acos(clampNum(ndot, -1, 1));
        const sinTheta = Math.sin(theta);
        const w1 = Math.sin((1 - t) * theta) / sinTheta;
        const w2 = Math.sin(t * theta) / sinTheta;
        sx = oldDx * w1 + ndx * w2;
        sy = oldDy * w1 + ndy * w2;
        sz = oldDz * w1 + ndz * w2;
        sw = oldDw * w1 + ndw * w2;
      }
      dlx = sx;
      dly = sy;
      dlz = sz;
      dlw = sw;
      metrics.limiterAngular += 1;
      metrics.totalLimiterAngular += 1;
      metrics.limiterLastAngularScale = t;

      const l11 = 1 - 2 * (dly * dly + dlz * dlz);
      const l12 = 2 * (dlx * dly - dlz * dlw);
      const l13 = 2 * (dlx * dlz + dly * dlw);
      const l22 = 1 - 2 * (dlx * dlx + dlz * dlz);
      const l23 = 2 * (dly * dlz - dlx * dlw);
      const l32 = 2 * (dly * dlz + dlx * dlw);
      const l33 = 1 - 2 * (dlx * dlx + dly * dly);
      const ley = Math.asin(clampNum(l13, -1, 1));
      let lex: number;
      let lez: number;
      if (Math.abs(l13) < 0.9999999) {
        lex = Math.atan2(-l23, l33);
        lez = Math.atan2(-l12, l11);
      } else {
        lex = Math.atan2(l32, l22);
        lez = 0;
      }
      ex = clampNum(lex, joint.limitLower[0], joint.limitUpper[0]);
      ey = clampNum(ley, joint.limitLower[1], joint.limitUpper[1]);
      ez = clampNum(lez, joint.limitLower[2], joint.limitUpper[2]);
      if (ex !== lex || ey !== ley || ez !== lez) {
        const r1 = Math.cos(ex * 0.5);
        const s1b = Math.sin(ex * 0.5);
        const r2 = Math.cos(ey * 0.5);
        const s2b = Math.sin(ey * 0.5);
        const r3 = Math.cos(ez * 0.5);
        const s3b = Math.sin(ez * 0.5);
        dlx = s1b * r2 * r3 + r1 * s2b * s3b;
        dly = r1 * s2b * r3 - s1b * r2 * s3b;
        dlz = r1 * r2 * s3b + s1b * s2b * r3;
        dlw = r1 * r2 * r3 - s1b * s2b * s3b;
      }
    } else {
      ex = clampNum(ex, joint.limitLower[0], joint.limitUpper[0]);
      ey = clampNum(ey, joint.limitLower[1], joint.limitUpper[1]);
      ez = clampNum(ez, joint.limitLower[2], joint.limitUpper[2]);
    }
    const appliedDot = oldDx * dlx + oldDy * dly + oldDz * dlz + oldDw * dlw;
    const appliedAngle = 2 * Math.acos(clampNum(Math.abs(appliedDot), 0, 1));
    const appliedAngular = appliedAngle / dt;
    if (appliedAngular > metrics.maxAppliedAngularSpeed) {
      metrics.maxAppliedAngularSpeed = appliedAngular;
    }

    const fdx = fx * dlw + fw * dlx + fy * dlz - fz * dly;
    const fdy = fy * dlw + fw * dly + fz * dlx - fx * dlz;
    const fdz = fz * dlw + fw * dlz + fx * dly - fy * dlx;
    const fdw = fw * dlw - fx * dlx - fy * dly - fz * dlz;
    const ft1x = 2 * (fdy * rdz - fdz * rdy);
    const ft1y = 2 * (fdz * rdx - fdx * rdz);
    const ft1z = 2 * (fdx * rdy - fdy * rdx);
    const twx = rdx + fdw * ft1x + (fdy * ft1z - fdz * ft1y);
    const twy = rdy + fdw * ft1y + (fdz * ft1x - fdx * ft1z);
    const twz = rdz + fdw * ft1z + (fdx * ft1y - fdy * ft1x);
    st.prevTail[o3] = oldTx;
    st.prevTail[o3 + 1] = oldTy;
    st.prevTail[o3 + 2] = oldTz;
    st.tail[o3] = hx + twx * len;
    st.tail[o3 + 1] = hy + twy * len;
    st.tail[o3 + 2] = hz + twz * len;
    st.prevHead[o3] = hx;
    st.prevHead[o3 + 1] = hy;
    st.prevHead[o3 + 2] = hz;
    st.prevFrame[o4] = fx;
    st.prevFrame[o4 + 1] = fy;
    st.prevFrame[o4 + 2] = fz;
    st.prevFrame[o4 + 3] = fw;
    st.delta[o4] = dlx;
    st.delta[o4 + 1] = dly;
    st.delta[o4 + 2] = dlz;
    st.delta[o4 + 3] = dlw;
    writeChangeQ(st, i, ifx, ify, ifz, ifw, fx, fy, fz, fw, oldDx, oldDy, oldDz, oldDw, dlx, dly, dlz, dlw);
    const changed = 2 * Math.acos(clampNum(Math.abs(oldDot), 0, 1)) > DELTA_DIRTY_EPS;
    st.dirty[i] = changed ? 1 : 0;
    // C1-fix 口径登记：maxAngle 仅由 Euler X/Z（|ex|/|ez|）更新，Y 轴偏转不计入。
    st.offsets[o2] = ex;
    st.offsets[o2 + 1] = ez;
    const ax = Math.abs(ex);
    const az = Math.abs(ez);
    if (ax > st.maxAngle) st.maxAngle = ax;
    if (az > st.maxAngle) st.maxAngle = az;

    const appliedRelX = st.tail[o3] - hx - prevRelX;
    const appliedRelY = st.tail[o3 + 1] - hy - prevRelY;
    const appliedRelZ = st.tail[o3 + 2] - hz - prevRelZ;
    const appliedLinear = Math.hypot(appliedRelX, appliedRelY, appliedRelZ) / dt;
    if (appliedLinear > metrics.maxAppliedLinearSpeed) metrics.maxAppliedLinearSpeed = appliedLinear;
    metrics.activeJoints += 1;
  }
}
