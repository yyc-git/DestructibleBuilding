// D26 superseded: 拍手(slam)公共面已停用（不对外导出）；仅保留内部历史状态机供离线历史测试。
import type { ArmSide, SlamPhase } from "./arm-ik";
import { normalizeArmSide } from "./arm-ik";
import { clamp, smoothstep } from "./math";
import { DEFAULTS } from "./params";
import type { SkillState } from "./skill-state";
import { createGrabState } from "./skill-state";
import {
  ActionExprKey,
  resolveActionExpression,
  startActionExpression,
  stopActionExpression,
} from "./expression";
import { cloneSkillState } from "./skills";

export interface SlamCaptureFlags {
  slamArmCaptured: boolean;
  slamSynergyCaptured: boolean;
}

export function clearSlamCapture(flags: SlamCaptureFlags): void {
  flags.slamArmCaptured = false;
  flags.slamSynergyCaptured = false;
}

export interface SlamState {
  active: boolean;
  side: ArmSide;
  phase: SlamPhase;
  t: number;
  elapsed: number;
  contactAge: number;
  targetX: number;
  targetZ: number;
  contact: boolean;
  lift: number;
  fingerCurl: number;
  ikWeight: number;
}

export interface SlamOpts {
  targetX?: number;
  targetZ?: number;
  x?: number;
  z?: number;
  side?: ArmSide;
}

export interface HandGrabPanel {
  x: number;
  y: number;
  z: number;
  side?: ArmSide;
  expression?: string;
}

export interface PalmSlamPanel {
  x: number;
  z: number;
  targetX?: number;
  targetZ?: number;
  side?: ArmSide;
  expression?: string;
}

export interface StanceGuardLike {
  id: string;
  phase: string;
}

export function createSlamState(): SlamState {
  return {
    active: false,
    side: "right",
    phase: "idle",
    t: 0,
    elapsed: 0,
    contactAge: -1,
    targetX: 0,
    targetZ: 0,
    contact: false,
    lift: 0,
    fingerCurl: 0,
    ikWeight: 0,
  };
}

function isCrawlStable(stance?: StanceGuardLike): boolean {
  if (!stance) return true;
  return stance.id === "crawl" && stance.phase === "stable";
}

function isStandStableState(state: SkillState): boolean {
  // branch-justification: stance.id/phase 是 StanceId/StancePhase 联合枚举（stand/crawl、stable/transition），状态机判定必须按枚举字面量比较
  return state.stance.id === "stand" && state.stance.phase === "stable";
}

function startHistoryActionBinding(
  s: SkillState,
  key: ActionExprKey,
  override?: string,
): void {
  const b = resolveActionExpression(key, override);
  stopActionExpression(s.expression);
  if (!b) return;
  startActionExpression(s.expression, b.morph, b.weight, {
    fadeInS: b.fadeInS,
    fadeOutS: b.fadeOutS,
    delayS: 0,
  });
}

// D26 superseded: 手抓/拍手内部历史入口已迁至非公共模块；公共 barrel 不导出。
export function beginHandGrab(state: SkillState, panel: HandGrabPanel): SkillState {
  if (
    !isStandStableState(state) ||
    state.action ||
    state.slam.active ||
    state.grab.active ||
    state.walk ||
    state.session ||
    !Number.isFinite(panel.x) ||
    !Number.isFinite(panel.y) ||
    !Number.isFinite(panel.z)
  ) {
    return state;
  }
  const s = cloneSkillState(state);
  s.velocity.set(0, 0, 0);
  s.settle = false;
  s.gait = null;
  s.grab = {
    ...createGrabState(),
    active: true,
    side: normalizeArmSide(panel.side),
    targetX: panel.x,
    targetY: panel.y,
    targetZ: panel.z,
  };
  startHistoryActionBinding(s, "handGrab", panel.expression);
  return s;
}

export function releaseHandGrab(state: SkillState): SkillState {
  if (!state.grab.active || state.grab.releasing) return state;
  const s = cloneSkillState(state);
  s.grab.releasing = true;
  s.grab.releaseT = 0;
  s.grab.releaseEase = s.grab.ease;
  stopActionExpression(s.expression);
  return s;
}

export function beginPalmSlam(state: SkillState, panel: PalmSlamPanel): SkillState {
  if (
    !isCrawlStable(state.stance) ||
    state.slam.active ||
    state.grab.active ||
    state.action ||
    state.walk ||
    state.session
  ) {
    return state;
  }
  const opts: SlamOpts = {
    targetX: panel.targetX !== undefined ? panel.targetX : panel.x,
    targetZ: panel.targetZ !== undefined ? panel.targetZ : panel.z,
    side: panel.side,
  };
  const s = cloneSkillState(state);
  if (!startPalmSlam(s.slam, opts, s.stance, s.worldBoundary)) return state;
  startHistoryActionBinding(s, "palm-slam", panel.expression);
  return s;
}

export function startPalmSlam(
  st: SlamState,
  opts: SlamOpts,
  stance?: StanceGuardLike,
  worldBoundary: number = DEFAULTS.worldBoundary,
): boolean {
  if (!st || st.active) return false;
  if (!isCrawlStable(stance)) return false;
  const tx = opts?.targetX !== undefined ? opts.targetX : opts?.x;
  const tz = opts?.targetZ !== undefined ? opts.targetZ : opts?.z;
  if (typeof tx !== "number" || typeof tz !== "number") return false;
  if (!Number.isFinite(tx) || !Number.isFinite(tz)) return false;
  if (
    Math.abs(tx) > worldBoundary ||
    Math.abs(tz) > worldBoundary
  ) {
    return false;
  }
  st.active = true;
  st.side = normalizeArmSide(opts?.side);
  st.phase = "lift";
  st.t = 0;
  st.elapsed = 0;
  st.contactAge = -1;
  st.targetX = tx;
  st.targetZ = tz;
  st.contact = false;
  st.lift = 0;
  st.fingerCurl = DEFAULTS.slamFingerOpen;
  st.ikWeight = 0;
  return true;
}

export function tickSlam(
  st: SlamState,
  dt: number,
  stance?: StanceGuardLike,
): SlamState {
  if (!st || !st.active) return st;
  if (!Number.isFinite(dt) || dt <= 0) return st;
  if (!isCrawlStable(stance)) {
    st.active = false;
    st.phase = "idle";
    st.t = 0;
    st.elapsed = 0;
    st.contactAge = -1;
    st.contact = false;
    st.lift = 0;
    st.fingerCurl = 0;
    st.ikWeight = 0;
    return st;
  }

  const liftS = DEFAULTS.slamLiftS;
  const dropS = DEFAULTS.slamDropS;
  const holdS = DEFAULTS.slamHoldS;
  const recoverS = DEFAULTS.slamRecoverS;
  const dropEnd = liftS + dropS;
  const holdEnd = dropEnd + holdS;
  const total = holdEnd + recoverS;
  const eps = 1e-9;

  st.t += dt;
  st.elapsed = st.t;
  const t = st.t;

  // branch-justification: ① 四阶段是 slam 状态机固定枚举，按累计时间分派阶段是核心语义 ② 阶段只有四段固定时长，无外部配置维度
  if (t < liftS - eps) {
    const u = clamp(t / liftS, 0, 1);
    st.phase = "lift";
    st.contact = false;
    const e = smoothstep(u, 0, 1);
    st.lift = e;
    st.fingerCurl = DEFAULTS.slamFingerOpen;
    st.ikWeight = e;
  } else if (t < dropEnd - eps) {
    const u = clamp((t - liftS) / dropS, 0, 1);
    const e = smoothstep(u, 0, 1);
    st.phase = "drop";
    st.contact = false;
    st.lift = 1 - e;
    st.fingerCurl =
      DEFAULTS.slamFingerOpen + (DEFAULTS.slamFingerCurl - DEFAULTS.slamFingerOpen) * e;
    st.ikWeight = 1;
  } else if (t < holdEnd - eps) {
    st.phase = "hold";
    st.contact = true;
    st.contactAge = st.contactAge < 0 ? 0 : st.contactAge + dt;
    st.lift = 0;
    st.fingerCurl = DEFAULTS.slamFingerCurl;
    st.ikWeight = 1;
  } else if (t < total - eps) {
    const u = clamp((t - holdEnd) / recoverS, 0, 1);
    st.phase = "recover";
    st.contact = false;
    st.contactAge = st.contactAge < 0 ? 0 : st.contactAge + dt;
    st.lift = smoothstep(u, 0, 1);
    st.fingerCurl = DEFAULTS.slamFingerCurl;
    st.ikWeight = 1 - smoothstep(u, 0, 1);
  } else {
    st.active = false;
    st.phase = "idle";
    st.t = 0;
    st.elapsed = 0;
    st.contactAge = -1;
    st.contact = false;
    st.lift = 0;
    st.fingerCurl = 0;
    st.ikWeight = 0;
  }
  return st;
}
