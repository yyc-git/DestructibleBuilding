// 变量名保留原版（逐式搬运）
import { Vector3 } from "three";
import {
  As,
  clamp,
  clampBoundary,
  clampBoundaryInPlace,
  cm,
  F0,
  gi,
  lerp,
  normalizeDirection,
  normalizeTarget,
  normalizeWalkSteps,
  Qi,
  smoothstep,
  wrapAngleDiff,
  yawForDirection,
} from "./math";
import { updateGait, sampleStep } from "./gait";
import { DEFAULTS } from "./params";
import { isWalking } from "./pose-plan";
import { beginStance, StanceId, tickStance } from "./stance";
import { FootIndex, Gait } from "./types";
import {
  ActionState,
  GrabState,
  HitEvent,
  KIND,
  SkillState,
  WalkSession,
  WalkState,
  appendHit,
  createSkillState,
} from "./skill-state";
import { liftOffAction, stepStompAction } from "./action";
import { tickSlam } from "./slam";
import {
  ActionExprKey,
  cloneExpressionState,
  resolveActionExpression,
  startActionExpression,
  stopActionExpression,
  tickExpression,
} from "./expression";

export interface StompPanel {
  x: number;
  z: number;
  foot: 0 | 1 | "next";
  expression?: string;
}

export interface WalkPanel {
  mode: "direction" | "target";
  x: number;
  z: number;
  steps: number;
  hitable?: boolean;
  expression?: string;
}

export interface WalkHoldOpts {
  direction?: { x?: number; z?: number };
  turn?: number;
  hitable?: boolean;
  expression?: string;
}

export interface BeginStompResult {
  state: SkillState;
  goal: { x: number; y: number; z: number } | null;
  clamped: boolean;
  ignored: boolean;
}

function cloneSample(
  sample: Record<string, Vector3> | null,
): Record<string, Vector3> | null {
  if (!sample) return null;
  const out: Record<string, Vector3> = {};
  for (const k of Object.keys(sample)) out[k] = sample[k].clone();
  return out;
}

export function cloneSkillState(s: SkillState): SkillState {
  return {
    ...s,
    p: s.p.clone(),
    feet: [s.feet[0].clone(), s.feet[1].clone()],
    velocity: s.velocity.clone(),
    gait: s.gait ? { ...s.gait } : null,
    walk: s.walk
      ? { ...s.walk, from: s.walk.from.clone(), dest: s.walk.dest.clone() }
      : null,
    action: s.action
      ? {
          ...s.action,
          goal: s.action.goal.clone(),
          from: s.action.from.clone(),
          base: s.action.base.clone(),
          both: [s.action.both[0].clone(), s.action.both[1].clone()],
          travel: s.action.travel.clone(),
        }
      : null,
    anchor: s.anchor ? s.anchor.clone() : null,
    session: s.session ? { ...s.session } : null,
    hits: s.hits.slice(),
    sample: cloneSample(s.sample),
    stance: { ...s.stance },
    slam: { ...s.slam },
    grab: { ...s.grab },
    expression: cloneExpressionState(s.expression),
  };
}

function startActionBinding(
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

function resetGrab(grab: GrabState): void {
  grab.active = false;
  grab.t = 0;
  grab.releasing = false;
  grab.releaseT = 0;
  grab.releaseEase = 0;
  grab.ease = 0;
  grab.fingerCurl = 0;
}

function isCrawlStable(state: SkillState): boolean {
  // branch-justification: ① 指定位置拍只在 crawl 稳态允许，是 stance 枚举的状态机守卫 ② 仅 stand/crawl 两态
  return state.stance.id === "crawl" && state.stance.phase === "stable";
}

function isStandStable(state: SkillState): boolean {
  // branch-justification: ① 程序化动作只在 stand 稳态允许，是 stance 枚举的状态机守卫 ② 仅 stand/crawl 两态
  return state.stance.id === "stand" && state.stance.phase === "stable";
}

export function isActionBusy(state: SkillState): boolean {
  return state.action !== null;
}

export function isSettled(state: SkillState): boolean {
  if (state.walk || state.action) return false;
  return state.velocity.length() <= DEFAULTS.settleSpeedFactor * state.h;
}

export function walkHitCount(state: SkillState): number {
  return state.walkCount;
}

export function beginStomp(state: SkillState, panel: StompPanel): BeginStompResult {
  if (state.action || !isStandStable(state) || state.grab.active || state.slam.active) {
    return { state, goal: null, clamped: false, ignored: true };
  }
  const s = cloneSkillState(state);
  const foot: FootIndex =
    panel.foot === "next" ? s.next : panel.foot === 0 ? 0 : panel.foot === 1 ? 1 : s.next;
  const target = normalizeTarget({ x: panel.x, z: panel.z }, { x: 0, z: 0 });
  const rawGoal = new Vector3(target.x, 0, target.z);
  const pivot = s.feet[1 - foot];
  const dx = rawGoal.x - pivot.x;
  const dz = rawGoal.z - pivot.z;
  const dist = Math.hypot(dx, dz);
  const radius = DEFAULTS.stompReachFactor * s.h;
  const clamped = dist > radius;
  let goal: Vector3;
  if (clamped) {
    const k = radius / dist;
    goal = new Vector3(pivot.x + dx * k, 0, pivot.z + dz * k);
  } else {
    goal = rawGoal;
  }
  goal = clampBoundary(goal, s.worldBoundary);

  s.walk = null;
  s.velocity.set(0, 0, 0);
  s.settle = false;
  s.gait = null;
  s.heading = s.yaw;
  const action: ActionState = {
    type: KIND.STOMP,
    i: foot,
    t: 0,
    heldTime: 0,
    power: DEFAULTS.stompPower,
    held: false,
    goal,
    from: s.feet[foot].clone(),
    base: s.p.clone(),
    both: [s.feet[0].clone(), s.feet[1].clone()],
    land: DEFAULTS.stompLand,
    tail: DEFAULTS.stompTail,
    releaseAt: 0,
    releaseTime: 0,
    mix: 0,
    landed: false,
    firstPerson: false,
    turning: false,
    heading: s.yaw,
    pitch: 0,
    travel: new Vector3(0, 0, 0),
    repeat: 0,
  };
  s.action = action;
  startActionBinding(s, "stomp", panel.expression);
  return {
    state: s,
    goal: { x: goal.x, y: goal.y, z: goal.z },
    clamped,
    ignored: false,
  };
}

export function beginCharge(state: SkillState, panel: StompPanel): BeginStompResult {
  if (state.action || !isStandStable(state) || state.grab.active || state.slam.active) {
    return { state, goal: null, clamped: false, ignored: true };
  }
  const s = cloneSkillState(state);
  const foot: FootIndex =
    panel.foot === "next" ? s.next : panel.foot === 0 ? 0 : panel.foot === 1 ? 1 : s.next;
  const target = normalizeTarget({ x: panel.x, z: panel.z }, { x: 0, z: 0 });
  const rawGoal = new Vector3(target.x, 0, target.z);
  const pivot = s.feet[1 - foot];
  const dx = rawGoal.x - pivot.x;
  const dz = rawGoal.z - pivot.z;
  const dist = Math.hypot(dx, dz);
  const radius = DEFAULTS.stompReachFactor * s.h;
  const clamped = dist > radius;
  let goal: Vector3;
  if (clamped) {
    const k = radius / dist;
    goal = new Vector3(pivot.x + dx * k, 0, pivot.z + dz * k);
  } else {
    goal = rawGoal;
  }
  goal = clampBoundary(goal, s.worldBoundary);

  s.walk = null;
  s.velocity.set(0, 0, 0);
  s.settle = false;
  s.gait = null;
  s.heading = s.yaw;
  const action: ActionState = {
    type: "charge",
    i: foot,
    t: 0,
    heldTime: 0,
    power: 0,
    held: true,
    goal,
    from: s.feet[foot].clone(),
    base: s.p.clone(),
    both: [s.feet[0].clone(), s.feet[1].clone()],
    land: DEFAULTS.stompLand,
    tail: DEFAULTS.chargeTail,
    releaseAt: 0,
    releaseTime: 0,
    mix: 0,
    landed: false,
    firstPerson: false,
    turning: false,
    heading: s.yaw,
    pitch: 0,
    travel: new Vector3(0, 0, 0),
    repeat: 0,
  };
  s.action = action;
  startActionBinding(s, "stomp", panel.expression);
  return {
    state: s,
    goal: { x: goal.x, y: goal.y, z: goal.z },
    clamped,
    ignored: false,
  };
}

export function releaseCharge(
  state: SkillState,
  aim?: { yaw: number; pitch: number },
): { state: SkillState; released: boolean } {
  const action = state.action;
  // branch-justification: ① 仅 charge 类型且仍按住才可 release（动作状态机+输入守卫） ② charge/stomp 固定两型，无配置维度
  if (!action || action.type !== "charge" || !action.held) {
    return { state, released: false };
  }
  const s = cloneSkillState(state);
  const a = s.action!;
  a.held = false;
  if (a.firstPerson && aim) {
    a.heading = aim.yaw;
    a.pitch = aim.pitch;
  }
  const lag = a.turning
    ? 0
    : Math.abs(wrapAngleDiff(s.yaw, a.heading)) / DEFAULTS.releaseTurnRate;
  a.releaseTime = a.t;
  a.releaseAt = Math.max(DEFAULTS.chargeReleaseMin, a.t + lag);
  a.land = a.releaseAt + DEFAULTS.chargeLandBase - DEFAULTS.chargeLandPowerSlope * a.power;
  return { state: s, released: true };
}

export function beginWalk(state: SkillState, panel: WalkPanel): SkillState {
  if (!isStandStable(state) || state.grab.active || state.slam.active) return state;
  const s = cloneSkillState(state);
  const steps = normalizeWalkSteps(panel.steps);
  const goalCount = walkHitCount(state) + steps;
  let session: WalkSession;
  if (panel.mode === "target") {
    const t = normalizeTarget({ x: panel.x, z: panel.z }, { x: Number.NaN, z: Number.NaN });
    if (Number.isFinite(t.x) && Number.isFinite(t.z)) {
      session = {
        mode: "target",
        dirX: 0,
        dirZ: 0,
        targetX: t.x,
        targetZ: t.z,
        steps,
        goalCount,
        released: false,
        hitable: panel.hitable !== false,
      };
      s.inputYaw = yawForDirection(t.x - s.p.x, t.z - s.p.z);
    } else {
      const d = normalizeDirection(null);
      session = {
        mode: "direction",
        dirX: d.x,
        dirZ: d.z,
        targetX: 0,
        targetZ: 0,
        steps,
        goalCount,
        released: false,
        hitable: panel.hitable !== false,
      };
      s.inputYaw = yawForDirection(d.x, d.z);
    }
  } else {
    const d = normalizeDirection({ x: panel.x, z: panel.z });
    session = {
      mode: "direction",
      dirX: d.x,
      dirZ: d.z,
      targetX: 0,
      targetZ: 0,
      steps,
      goalCount,
      released: false,
      hitable: panel.hitable !== false,
    };
    s.inputYaw = yawForDirection(d.x, d.z);
  }
  s.session = session;
  startActionBinding(s, "walk", panel.expression);
  return s;
}

export function beginWalkHold(state: SkillState, opts?: WalkHoldOpts): SkillState {
  if (!isStandStable(state) || state.grab.active || state.slam.active) return state;
  const s = cloneSkillState(state);
  const turn = opts?.turn;
  let d: { x: number; z: number };
  if (typeof turn === "number" && Number.isFinite(turn)) {
    const f = F0(turn);
    d = { x: f.x, z: f.z };
  } else {
    d = normalizeDirection(opts?.direction);
  }
  s.session = {
    mode: "direction",
    dirX: d.x,
    dirZ: d.z,
    targetX: 0,
    targetZ: 0,
    steps: Number.POSITIVE_INFINITY,
    goalCount: Number.POSITIVE_INFINITY,
    released: false,
    hold: true,
    hitable: opts?.hitable !== false,
  };
  s.inputYaw = yawForDirection(d.x, d.z);
  startActionBinding(s, "walkHold", opts?.expression);
  return s;
}

export function walkStop(state: SkillState): SkillState {
  const s = cloneSkillState(state);
  if (s.session) s.session = { ...s.session, released: true };
  if (s.walk) s.walk = { ...s.walk, quiet: true };
  stopActionExpression(s.expression);
  return s;
}

export function requestStance(
  state: SkillState,
  target: StanceId,
): { state: SkillState; started: boolean } {
  // branch-justification: ① 变身只能在姿势稳态发起（状态机守卫） ② 阶段仅 stable/transition 两值
  if (
    state.stance.phase !== "stable" ||
    isActionBusy(state) ||
    state.grab.active ||
    state.slam.active
  ) {
    return { state, started: false };
  }
  const proceduralActive =
    isWalking(state) ||
    state.walk !== null ||
    (state.session !== null && !state.session.released);
  if (proceduralActive || !isSettled(state)) {
    return { state, started: false };
  }
  const s = cloneSkillState(state);
  const started = beginStance(s.stance, target, { busy: false, walking: false });
  if (!started) return { state, started: false };
  stopActionExpression(s.expression);
  s.walk = null;
  s.session = null;
  s.velocity.set(0, 0, 0);
  s.settle = false;
  s.gait = null;
  return { state: s, started: true };
}

// D26 superseded: 手抓/拍手内部历史入口已迁至非公共 src/ik/slam.ts。

function tickGrab(draft: SkillState, dt: number): void {
  const grab = draft.grab;
  if (!grab.active) return;
  if (!(draft.stance.id === "stand" && draft.stance.phase === "stable")) {
    resetGrab(grab);
    stopActionExpression(draft.expression);
    return;
  }
  const releaseS = DEFAULTS.grabReleaseS > 0 ? DEFAULTS.grabReleaseS : 0.3;
  const easeS = DEFAULTS.grabEaseS > 0 ? DEFAULTS.grabEaseS : 0.35;
  if (grab.releasing) {
    grab.releaseT += dt;
    const u = clamp(grab.releaseT / releaseS, 0, 1);
    const factor = 1 - u;
    grab.ease = grab.releaseEase * factor;
    grab.fingerCurl = DEFAULTS.grabFingerCurl * grab.ease;
    if (grab.releaseT >= releaseS - 1e-9) {
      resetGrab(grab);
      stopActionExpression(draft.expression);
    }
    return;
  }
  grab.t += dt;
  const u = clamp(grab.t / easeS, 0, 1);
  grab.ease = smoothstep(u, 0, 1);
  grab.fingerCurl = DEFAULTS.grabFingerCurl * grab.ease;
}

function hitWalk(draft: SkillState, center: Vector3, foot: FootIndex): void {
  appendHit(draft, {
    kind: KIND.WALK,
    foot,
    power: DEFAULTS.walkHitPower,
    x: center.x,
    y: 0,
    z: center.z,
    t: draft.time,
  });
}

interface WalkSteer {
  l: boolean;
  h: number;
  d: number;
  c: number;
  p: number;
  m: boolean;
  g: boolean;
  M: Vector3;
  L: number;
  j: number[];
}

function steerWalk(
  s: SkillState,
  dt: number,
  move: Vector3,
  headingOverride?: number,
): WalkSteer {
  const a = s.h;
  const r = s.velocity;
  const l = move.lengthSq() > 0;
  const o = headingOverride !== undefined ? headingOverride : l ? cm(move) : s.heading;
  s.heading = o;
  const h = wrapAngleDiff(s.yaw, o);
  const d = Math.abs(h);
  const c = smoothstep(d, 0.3, 1.9);
  const f = move.clone().multiplyScalar(a * s.walkSpeedFactor * (1 - c * 0.97));
  r.lerp(f, Qi(l ? 14 + c * 9 : 20, dt));
  if (!l && r.length() < DEFAULTS.settleSpeedFactor * a) r.set(0, 0, 0);
  const u = s.worldBoundary - a * 0.086;
  for (const axis of ["x", "z"] as const) {
    if (Math.abs(s.p[axis]) >= u && s.p[axis] * r[axis] > 0) r[axis] = 0;
  }
  const p = r.length() / a;
  const m = p > 0.003;
  const g = d > 0.022;
  const y = s.feet[1].clone().sub(s.feet[0]);
  const b = Math.hypot(y.x, y.z);
  const w = Math.atan2(-y.z, y.x);
  const x = Math.acos(clamp((0.061 * a) / Math.max(0.001, b), 0, 1));
  const v = dt * 6.18;
  const z = s.yaw + clamp(h * Qi(13, dt), -v, v);
  const T = w + clamp(wrapAngleDiff(w, z), -x, x);
  s.yaw += clamp(wrapAngleDiff(s.yaw, T), -v, v);
  const k = s.yaw + clamp(wrapAngleDiff(s.yaw, o), -0.9, 0.9);
  const M = gi(k);
  const L = a * lerp(0.078, 0.055, smoothstep(p, 0.045, 0.26) * (1 - c));
  const P = (foot: number): Vector3 =>
    s.p.clone().addScaledVector(M, (foot ? 1 : -1) * L);
  const j = s.feet.map((footPos, idx) => As(footPos, P(idx)));
  return { l, h, d, c, p, m, g, M, L, j };
}

function ensureWalkCycle(s: SkillState, dt: number, st: WalkSteer): boolean {
  if (!s.walk) {
    const a = s.h;
    const U = Math.max(...st.j);
    const H = !st.l && s.settle && U > a * 0.024;
    if (!st.m && !st.g && !H) {
      s.settle = false;
      s.swing *= Math.exp(-dt * 12);
      s.gait = updateGait(s.gait, null, dt, 0, 0);
      return false;
    }
    let $: FootIndex = s.next;
    if (!s.settle && st.d > 0.4) $ = st.h > 0 ? 0 : 1;
    if (H || U > a * 0.19) $ = st.j[0] > st.j[1] ? 0 : 1;
    const Y = !st.l || st.d > 1.4;
    const K = DEFAULTS.gaitTau;
    const q = lerp(Y ? 0.205 : K, 0.15, smoothstep(st.d, 0.18, 0.91));
    const walk: WalkState = {
      i: $,
      from: s.feet[$].clone(),
      dest: s.feet[$].clone(),
      t: 0,
      period: q,
      quiet: Y,
    };
    s.walk = walk;
    s.next = $;
    s.settle = true;
  }
  return true;
}

function advanceWalkCycle(s: SkillState, dt: number, st: WalkSteer): void {
  const a = s.h;
  const r = s.velocity;
  const M = st.M;
  const L = st.L;
  const C = s.walk!;
  const A = C.i;
  const I = A ? 1 : -1;
  const S = s.feet[1 - A];
  C.t += dt * (1 + 1.55 * st.c * smoothstep(C.period, 0.16, 0.36));
  const E = clamp(C.t / C.period, 0, 1);
  const N = s.feet[A];
  const B = C.period * (1 - E + 0.48);
  const P = (foot: number): Vector3 =>
    s.p.clone().addScaledVector(M, (foot ? 1 : -1) * L);
  const O = P(A).addScaledVector(r, B);
  const R = O.clone().sub(S).dot(M) * I;
  if (R < 0.079 * a) O.addScaledVector(M, (0.079 * a - R) * I);
  O.sub(S).clampLength(0, 0.38 * a).add(S);
  clampBoundaryInPlace(O, s.worldBoundary + 1);
  C.dest.lerp(O, (1 - smoothstep(E, 0.72, 0.97)) * Qi(36, dt));
  const G: Gait = updateGait(s.gait, s.walk ? s.walk.period : null, dt, st.p, st.h, (A + E) * 0.5);
  s.gait = G;
  const F = sampleStep(A, E, G.run, C.quiet);
  N.lerpVectors(C.from, C.dest, F.forward);
  N.y = a * F.height * (C.quiet ? 1 : lerp(0.43, 1, G.amount));
  s.p.addScaledVector(r, dt);
  for (const U of [0, 1] as const) {
    const H = gi(s.yaw).multiplyScalar((U ? 1 : -1) * a * 0.055);
    const $ = s.feet[U].clone().sub(H);
    $.y = 0;
    s.p.sub($).clampLength(0, 0.208 * a).add($);
  }
  clampBoundaryInPlace(s.p, s.worldBoundary);
  const D = s.feet[1].clone().sub(s.feet[0]).dot(F0(s.yaw)) / a;
  s.swing = lerp(s.swing, clamp(D * 2.56, -0.46, 0.46), Qi(17, dt));
  if (E >= 1) {
    N.y = 0;
    s.last = A;
    s.next = (1 - A) as FootIndex;
    s.anchor = N.clone();
    const quiet = C.quiet;
    const from = C.from.clone();
    s.walk = null;
    if (!quiet && s.session?.hitable !== false && As(N, from) > 0.031 * a) {
      hitWalk(s, N, A);
    }
  }
}

export function walkStep(
  draft: SkillState,
  dt: number,
  move: Vector3,
  headingOverride?: number,
): void {
  const st = steerWalk(draft, dt, move, headingOverride);
  if (!ensureWalkCycle(draft, dt, st)) return;
  advanceWalkCycle(draft, dt, st);
}

const ZERO_MOVE = new Vector3(0, 0, 0);

export function centerFeet(
  feet: [Vector3, Vector3],
  action?: { t: number; base: Vector3 } | null,
): Vector3 {
  const p = feet[0].clone().add(feet[1]).multiplyScalar(0.5);
  p.y = 0;
  if (action) p.lerp(action.base, 1 - smoothstep(action.t, 0, DEFAULTS.centerEase));
  return p;
}

export interface TargetPlayer {
  yaw: number;
  pitch: number;
  step: boolean;
  eye?: number;
}

export function targetPoint(
  state: SkillState,
  player: TargetPlayer,
  foot: FootIndex,
  yawOverride?: number,
  pitchOverride?: number,
): Vector3 {
  const s = state;
  const h = s.h;
  const yaw = yawOverride ?? (player.step ? player.yaw : s.yaw);
  const pitch = pitchOverride ?? player.pitch;
  const a = F0(yaw);
  const r = gi(yaw);
  const base = s.action?.base ?? s.p;
  const head = base.clone();
  if (s.action?.firstPerson ?? player.step) {
    const eye = player.eye || DEFAULTS.eye;
    const y =
      DEFAULTS.targetBaseBias +
      (eye * Math.cos(pitch)) /
        Math.max(DEFAULTS.targetPitchDenomMin, -Math.sin(pitch));
    head.addScaledVector(a, h * y);
  } else {
    head
      .addScaledVector(a, DEFAULTS.targetThirdForward * h)
      .addScaledVector(r, (foot ? 1 : -1) * DEFAULTS.targetThirdSide * h);
  }
  const c =
    (!s.action || s.action.turning) &&
    Math.abs(wrapAngleDiff(s.yaw, yaw)) > DEFAULTS.targetTurnThreshold
      ? base
          .clone()
          .addScaledVector(r, (foot ? -1 : 1) * DEFAULTS.targetPivotSide * h)
      : s.feet[1 - foot];
  const f = head.clone().sub(c);
  f.y = 0;
  const u = clamp(f.dot(a), DEFAULTS.targetForwardMin * h, DEFAULTS.targetForwardMax * h);
  const p = clamp(
    f.dot(r) * (foot ? 1 : -1),
    DEFAULTS.targetSideMin * h,
    DEFAULTS.targetSideMax * h,
  );
  return clampBoundary(
    a
      .multiplyScalar(u)
      .addScaledVector(r, p * (foot ? 1 : -1))
      .clampLength(0, DEFAULTS.targetLengthMax * h)
      .add(c),
    s.worldBoundary,
  );
}

export function beginPlayerAction(
  state: SkillState,
  player: TargetPlayer,
  type: ActionState["type"],
  opts?: { foot?: FootIndex },
): { state: SkillState; started: boolean } {
  if (state.action || !isStandStable(state) || state.grab.active || state.slam.active) {
    return { state, started: false };
  }
  const s = cloneSkillState(state);
  const foot = opts?.foot ?? (s.walk ? s.walk.i : s.next);
  const a = player.step ? player.yaw : s.yaw;
  const turning = Math.abs(wrapAngleDiff(s.yaw, a)) > DEFAULTS.targetTurnThreshold;
  // branch-justification: ① 原版 begin 在 turning && walk 时保留 walk 并置 quiet，否则清空（原版 28845-28860）② 仅此两态，无配置维度
  if (turning && s.walk) s.walk = { ...s.walk, from: s.walk.from.clone(), dest: s.walk.dest.clone(), quiet: true };
  else s.walk = null;
  s.velocity.set(0, 0, 0);
  s.settle = false;
  const goal = targetPoint(s, player, foot, a, player.pitch).setY(0);
  // branch-justification: ① 原版 s6/begin 对 type 做 charge/jump/stomp 三分支，逐值对应 L0 实值（28307-28318/28879-28885）② 不能用配置字段（各 type 的 land/tail/power 基值与原版公式逐字对应，配置化=手工抄一遍更易偏离）
  if (type === "jump") {
    goal.copy(s.p).addScaledVector(F0(a), DEFAULTS.jumpAdvanceFactor * s.h);
  }
  clampBoundaryInPlace(goal, s.worldBoundary);
  const action: ActionState = {
    type,
    i: foot,
    t: 0,
    heldTime: 0,
    // branch-justification: ① 原版 s6/begin 对 type 做 charge/jump/stomp 三分支，逐值对应 L0 实值（28307-28318/28879-28885）② 不能用配置字段（各 type 的 land/tail/power 基值与原版公式逐字对应，配置化=手工抄一遍更易偏离）
    power:
      type === "jump"
        ? DEFAULTS.jumpPower
        : type === "charge"
          ? 0
          : DEFAULTS.stompPower,
    // branch-justification: ① 原版 s6/begin 对 type 做 charge/jump/stomp 三分支，逐值对应 L0 实值（28307-28318/28879-28885）② 不能用配置字段（各 type 的 land/tail/power 基值与原版公式逐字对应，配置化=手工抄一遍更易偏离）
    held: type === "charge",
    goal,
    from: s.feet[foot].clone(),
    base: s.p.clone(),
    both: [s.feet[0].clone(), s.feet[1].clone()],
    // branch-justification: ① 原版 s6/begin 对 type 做 charge/jump/stomp 三分支，逐值对应 L0 实值（28307-28318/28879-28885）② 不能用配置字段（各 type 的 land/tail/power 基值与原版公式逐字对应，配置化=手工抄一遍更易偏离）
    land: type === "jump" ? DEFAULTS.jumpLand : DEFAULTS.stompLand,
    tail:
      // branch-justification: ① 原版 s6/begin 对 type 做 charge/jump/stomp 三分支，逐值对应 L0 实值（28307-28318/28879-28885）② 不能用配置字段（各 type 的 land/tail/power 基值与原版公式逐字对应，配置化=手工抄一遍更易偏离）
      type === "jump"
        ? DEFAULTS.jumpTail
        // branch-justification: ① 原版 s6/begin 对 type 做 charge/jump/stomp 三分支，逐值对应 L0 实值（28307-28318/28879-28885）② 不能用配置字段（各 type 的 land/tail/power 基值与原版公式逐字对应，配置化=手工抄一遍更易偏离）
        : type === "charge"
          ? DEFAULTS.chargeTail
          : DEFAULTS.stompTail,
    releaseAt: 0,
    releaseTime: 0,
    mix: 0,
    landed: false,
    firstPerson: player.step,
    turning,
    heading: a,
    pitch: player.pitch,
    travel: new Vector3(0, 0, 0),
    repeat: 0,
  };
  s.action = action;
  if (!turning) liftOffAction(s);
  s.anchor = null;
  startActionBinding(s, "stomp", undefined);
  return { state: s, started: true };
}

export function playerSpecial(
  state: SkillState,
  player: TargetPlayer,
  e: number,
): { state: SkillState; started: boolean } {
  if (state.action) return { state, started: false };
  const type: ActionState["type"] = e === 4 ? "jump" : "stomp";
  const res = beginPlayerAction(state, player, type);
  if (!res.started) return res;
  const s = cloneSkillState(res.state);
  const a = s.action!;
  a.special = e;
  if (e === 0) a.power = DEFAULTS.special0Power;
  else if (e === 1) a.power = DEFAULTS.special1Power;
  else if (e === 2) {
    a.power = DEFAULTS.special2Power;
    a.land = DEFAULTS.special2Land;
    a.repeat = DEFAULTS.special2Repeat;
  } else if (e === 3) {
    a.land = DEFAULTS.special3Land;
    a.power = 1;
  }
  return { state: s, started: true };
}

export function tickSkills(
  state: SkillState,
  dt: number,
  moveOverride?: Vector3,
  aim?: TargetPlayer,
  stepWalk?: { camYaw: number; shift: boolean; control: boolean },
): { state: SkillState; events: HitEvent[] } {
  if (!Number.isFinite(dt) || dt <= 0) return { state, events: [] };
  const draft = cloneSkillState(state);
  const previousHits = new Set(state.hits);
  draft.time += dt;

  let moveInput = new Vector3(0, 0, 0);
  if (draft.session && !draft.session.released) {
    if (draft.session.mode === "target") {
      draft.inputYaw = yawForDirection(
        draft.session.targetX - draft.p.x,
        draft.session.targetZ - draft.p.z,
      );
    } else {
      draft.inputYaw = yawForDirection(draft.session.dirX, draft.session.dirZ);
    }
    moveInput = F0(draft.inputYaw);
  }
  if (moveOverride !== undefined) moveInput = moveOverride;

  tickStance(draft.stance, dt);
  tickGrab(draft, dt);
  const slamWasActive = draft.slam.active;
  tickSlam(draft.slam, dt, draft.stance);
  if (slamWasActive && !draft.slam.active) stopActionExpression(draft.expression);

  let dragGrind = false;
  if (draft.action) {
    stepStompAction(draft, dt, {
      aim,
      walkZeroTurn: (d, ddt, heading) => walkStep(d, ddt, ZERO_MOVE, heading),
      target: (d, foot, yaw, pitch) =>
        targetPoint(
          d,
          {
            yaw: aim?.yaw ?? d.yaw,
            pitch: aim?.pitch ?? pitch,
            step: aim?.step ?? false,
            eye: aim?.eye,
          },
          foot,
          yaw,
          pitch,
        ),
    });
  } else if (stepWalk) {
    // branch-justification: ① 原版 giant() step 分支：walk 延续 / Shift-Ctrl 碾压 / 0.28 门触发原地转向 walk / 否则仅 gait 衰减（原版 29182-29211）② 仅 G 模式传入 stepWalk
    if (draft.walk) {
      walkStep(draft, dt, ZERO_MOVE, stepWalk.camYaw);
    } else if (stepWalk.shift || stepWalk.control) {
      // branch-justification: ① 原版 giant() Shift/Ctrl 碾压分支在 walk 分支之后、0.28 门之前，执行后提前 return 跳过底部清零（29185-29207）② 仅该按键组合进入，无配置维度
      dragGrind = true;
      const hCtrl = stepWalk.control;
      draft.twist =
        Math.sin(draft.time * DEFAULTS.grindTwistFreq) * DEFAULTS.grindTwistAmp;
      draft.tilt = hCtrl ? DEFAULTS.grindTilt : 0;
      const foot = draft.feet[draft.last];
      if (hCtrl) {
        foot.y = DEFAULTS.grindFootLift * draft.h;
        draft.grind -= dt;
        if (draft.grind <= 0) {
          draft.grind = DEFAULTS.grindInterval;
          appendHit(draft, {
            kind: KIND.GRIND,
            foot: draft.last,
            power: 0,
            x: foot.x,
            y: foot.y,
            z: foot.z,
            t: draft.time,
            radius: draft.h * DEFAULTS.grindRadius,
          });
        }
      }
    } else if (
      Math.abs(wrapAngleDiff(draft.yaw, stepWalk.camYaw)) > DEFAULTS.stepWalkGate ||
      draft.settle
    ) {
      walkStep(draft, dt, ZERO_MOVE, stepWalk.camYaw);
    } else if (draft.gait) {
      draft.gait = updateGait(draft.gait, null, dt, 0, 0);
    }
  } else {
    walkStep(draft, dt, moveInput);
  }
  draft.dragActive = dragGrind;
  if (!dragGrind) {
    if (!draft.action && !draft.walk) {
      draft.feet[0].y = 0;
      draft.feet[1].y = 0;
    }
    if (!(draft.action && draft.action.special === 1)) {
      draft.tilt = 0;
      draft.twist = 0;
    }
  }

  if (draft.session && !draft.session.released && !draft.session.hold) {
    if (walkHitCount(draft) >= draft.session.goalCount) {
      draft.session = { ...draft.session, released: true };
      stopActionExpression(draft.expression);
    }
  }

  tickExpression(draft.expression, dt);

  return {
    state: draft,
    events: draft.hits.filter((h) => !previousHits.has(h)),
  };
}

export { createSkillState };
