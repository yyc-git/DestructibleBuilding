// 变量名保留原版（逐式搬运）
import { Vector3 } from "three";
import { JUMP, RIGHT_STOMP } from "./action-tables";
import type { StompSample } from "./action-tables";
import { clamp, F0, gi, lerp, smoothstep, wrapAngleDiff } from "./math";
import { DEFAULTS } from "./params";
import { ActionState, ActionType, KIND, SkillState, appendHit } from "./skill-state";
import { FootIndex } from "./types";
import { stopActionExpression } from "./expression";

export interface ActionStepContext {
  aim?: { yaw: number; pitch: number; step: boolean };
  walkZeroTurn?: (draft: SkillState, dt: number, heading: number) => void;
  target?: (draft: SkillState, foot: FootIndex, yaw: number, pitch: number) => Vector3;
}

export function sampleAction(type: ActionType, c: number): Record<string, Vector3> {
  // branch-justification: ① 原版 s6 采样表按 type 三态字面量分派（jump 用独立原版帧表，charge/stomp 共用），逐值对应 L0 实值（28307-28318/27736-27746）② 不能用配置字段（三张固定原版表与 type 枚举一一绑定，配置化只会复制枚举、偏离逐值源表）
  const table: StompSample[] = type === "jump" ? JUMP : RIGHT_STOMP;
  const n = clamp(c, 0, table.length - 1.001);
  const o = Math.floor(n);
  const out: Record<string, Vector3> = {};
  for (const key of Object.keys(table[o])) {
    const a = table[o][key];
    const b = table[o + 1][key];
    out[key] = new Vector3(a[0], a[1], a[2]).lerp(
      new Vector3(b[0], b[1], b[2]),
      n - o,
    );
  }
  return out;
}

export function sampleRightStomp(c: number): Record<string, Vector3> {
  return sampleAction("stomp", c);
}

function lm(draft: SkillState, e: FootIndex, t: number): void {
  if (t <= 0) return;
  const n = draft.h;
  const o = draft.feet[1 - e];
  const s = draft.feet[e];
  const a = gi(draft.yaw).multiplyScalar(e ? 1 : -1);
  const r = F0(draft.yaw);
  const l = o
    .clone()
    .setY(0)
    .addScaledVector(a, 0.042 * n)
    .addScaledVector(r, 0.01 * n);
  draft.p.lerp(l, t);
  const h = o
    .clone()
    .setY(s.y)
    .addScaledVector(a, 0.135 * n)
    .addScaledVector(r, 0.145 * n);
  s.lerp(h, t);
  if (draft.sample?.body) draft.sample.body.z *= 1 - 0.52 * t;
}

function stompTrajectory(draft: SkillState, e: ActionState): void {
  const t = e.i;
  const r = draft.h;
  const a = e.t;
  const l = 1 - smoothstep(a, 0, 0.18);
  // branch-justification: ① 原版 s6 轨迹/落地/收尾按 type 字面量分支，逐值对应 L0 实值（28307-28318/29014/29056）② 不能用配置字段（每个 type 的采样表/抬脚/尾窗公式是原版固定分支，配置化=手工抄公式更易偏离）
  if (e.type !== "jump") draft.feet[1 - t].y = e.both[1 - t].y * l;
  const h = clamp(a / e.land, 0, 1);
  let f: Record<string, Vector3>;
  let mix: number;
  let d = 0;
  if (e.type === "charge") {
    const cMix =
      smoothstep(a, 0, 0.34) * (e.held ? 1 : 1 - smoothstep(a, e.releaseAt, e.land));
    d = cMix;
    const fprog = e.held
      ? a
      : lerp(
          e.releaseTime,
          0.49,
          clamp((a - e.releaseTime) / (e.land - 0.075 - e.releaseTime), 0, 1),
        );
    const u = smoothstep(fprog, 0, 0.49);
    draft.feet[t].lerpVectors(e.from, e.goal, u);
    const side = gi(draft.yaw).multiplyScalar(t ? 1 : -1);
    const m = draft.feet[t].clone().sub(draft.feet[1 - t]).dot(side);
    if (m < DEFAULTS.chargeSideMin * r) {
      draft.feet[t].addScaledVector(side, DEFAULTS.chargeSideMin * r - m);
    }
    draft.feet[t].y =
      e.from.y * l + r * (DEFAULTS.chargeLiftBase + DEFAULTS.chargeLiftPower * e.power) * cMix;
    f = sampleAction(
      "charge",
      DEFAULTS.chargeFrameBase +
        cMix * (DEFAULTS.chargeFramePowerBase + DEFAULTS.chargeFramePowerGain * e.power),
    );
    mix = cMix * DEFAULTS.chargeMixScale;
    // branch-justification: ① 原版 s6 轨迹/落地/收尾按 type 字面量分支，逐值对应 L0 实值（28307-28318/29014/29056）② 不能用配置字段（每个 type 的采样表/抬脚/尾窗公式是原版固定分支，配置化=手工抄公式更易偏离）
  } else if (e.type === "jump") {
    const c =
      a <= e.land
        ? h * DEFAULTS.jumpLandFrame
        : DEFAULTS.jumpLandFrame + DEFAULTS.jumpTailFrameRate * (a - e.land);
    f = sampleAction("jump", c);
    mix =
      smoothstep(a, 0, DEFAULTS.jumpMixIn) *
      (1 - smoothstep(c, DEFAULTS.jumpMixFadeStart, DEFAULTS.jumpMixFadeEnd));
    const u = smoothstep(c, DEFAULTS.jumpTravelStart, DEFAULTS.jumpTravelEnd);
    for (const idx of [0, 1] as const) {
      draft.feet[idx].copy(e.both[idx]).addScaledVector(e.travel, u);
      const sideFoot = idx === 1 ? f.rfoot : f.lfoot;
      draft.feet[idx].y =
        e.both[idx].y * l +
        Math.max(0, sideFoot.y - DEFAULTS.jumpLiftBase) *
          r *
          (1 - smoothstep(c, DEFAULTS.jumpLiftFadeStart, DEFAULTS.jumpLiftFadeEnd));
    }
  } else {
    const c =
      a <= e.land
        ? h * DEFAULTS.stompLandFrame
        : DEFAULTS.stompLandFrame + DEFAULTS.stompTailFrameRate * (a - e.land);
    f = sampleAction("stomp", c);
    mix =
      smoothstep(a, 0, DEFAULTS.stompMixIn) *
      (1 - smoothstep(c, DEFAULTS.stompMixFadeStart, DEFAULTS.stompMixFadeEnd));
    d =
      smoothstep(h, 0.18, 0.68) *
      (1 - smoothstep(a, Math.min(e.land * 0.7, e.land - 0.24), e.land));
    draft.feet[t].lerpVectors(e.from, e.goal, smoothstep(h, 0.18, 0.94));
    draft.feet[t].y =
      e.from.y * l +
      r *
        (e.special === 3 ? DEFAULTS.special3Lift : 1) *
        Math.max(0, f.rfoot.y - DEFAULTS.stompFootLiftBase) *
        (1 - smoothstep(h, 0.91, 1));
  }
  draft.sample = f;
  e.mix = mix;

  draft.p.copy(draft.feet[0]).add(draft.feet[1]).multiplyScalar(0.5);
  draft.p.y = 0;
  draft.p.lerp(e.base, 1 - smoothstep(a, 0, DEFAULTS.centerEase));
  // branch-justification: ① 原版 s6 轨迹/落地/收尾按 type 字面量分支，逐值对应 L0 实值（28307-28318/29014/29056）② 不能用配置字段（每个 type 的采样表/抬脚/尾窗公式是原版固定分支，配置化=手工抄公式更易偏离）
  if (e.type !== "jump") {
    lm(draft, t, d);
    if (!t) {
      for (const limb of ["arm", "elbow"]) {
        const lk = "l" + limb;
        const rk = "r" + limb;
        const u = f[lk];
        if (u && f[rk]) {
          f[lk] = f[rk];
          f[rk] = u;
          f[lk].x *= -1;
          f[rk].x *= -1;
        }
      }
      if (f.body) f.body.x *= -1;
    }
  }
}

export function liftOffAction(draft: SkillState): void {
  const a = draft.action;
  if (!a) return;
  draft.gait = null;
  a.turning = false;
  draft.settle = false;
  draft.yaw += wrapAngleDiff(draft.yaw, a.heading);
  draft.heading = draft.yaw;
  a.base.copy(draft.p);
  a.from.copy(draft.feet[a.i]);
  a.both[0].copy(draft.feet[0]);
  a.both[1].copy(draft.feet[1]);
  // branch-justification: ① 原版 s6 轨迹/落地/收尾按 type 字面量分支，逐值对应 L0 实值（28307-28318/29014/29056）② 不能用配置字段（每个 type 的采样表/抬脚/尾窗公式是原版固定分支，配置化=手工抄公式更易偏离）
  if (a.type === "jump") {
    const n = draft.feet[0].clone().lerp(draft.feet[1], 0.5).setY(0);
    for (const axis of ["x", "z"] as const) {
      const s = draft.feet[0][axis] - n[axis];
      const t = draft.feet[1][axis] - n[axis];
      a.goal[axis] = clamp(
        a.goal[axis],
        -draft.worldBoundary - Math.min(s, t),
        draft.worldBoundary - Math.max(s, t),
      );
    }
    a.travel.copy(a.goal).sub(n);
  }
}

export function stepStompAction(
  draft: SkillState,
  dt: number,
  ctx?: ActionStepContext,
): void {
  const a = draft.action;
  if (!a) return;
  if (a.held) {
    if (a.firstPerson && ctx?.aim) a.heading = ctx.aim.yaw;
    a.heldTime += dt;
    a.power = clamp(
      (a.heldTime - DEFAULTS.chargePowerStart) / DEFAULTS.chargePowerSpan,
      0,
      1,
    );
  }
  if (a.turning) {
    ctx?.walkZeroTurn?.(draft, dt, a.heading);
    if (a.held && ctx?.target) {
      const yaw = ctx.aim?.step ? ctx.aim.yaw : draft.yaw;
      a.goal.copy(ctx.target(draft, a.i, yaw, ctx.aim?.pitch ?? a.pitch));
    }
    if (
      draft.walk ||
      Math.abs(wrapAngleDiff(draft.yaw, a.heading)) > DEFAULTS.walkHeadingGate
    ) {
      return;
    }
    liftOffAction(draft);
  }
  a.t += dt;
  draft.swing *= Math.exp(-dt * 12);
  // branch-justification: ① 原版 s6 轨迹/落地/收尾按 type 字面量分支，逐值对应 L0 实值（28307-28318/29014/29056）② 不能用配置字段（每个 type 的采样表/抬脚/尾窗公式是原版固定分支，配置化=手工抄公式更易偏离）
  if (a.type === "charge" && !a.landed) {
    draft.yaw += clamp(
      wrapAngleDiff(draft.yaw, a.heading),
      -dt * DEFAULTS.chargeYawFollowRate,
      dt * DEFAULTS.chargeYawFollowRate,
    );
    a.heading = draft.yaw;
    draft.heading = draft.yaw;
    if (a.firstPerson && ctx?.target) {
      const pitch = a.held ? (ctx.aim?.pitch ?? a.pitch) : a.pitch;
      a.goal.copy(ctx.target(draft, a.i, draft.yaw, pitch));
    }
  }
  stompTrajectory(draft, a);
  const r = a.t;
  if (!a.held && r >= a.land && !a.landed) {
    a.landed = true;
    draft.last = a.i;
    draft.next = (1 - a.i) as FootIndex;
    draft.feet[a.i].y = 0;
    // branch-justification: ① 原版 s6 轨迹/落地/收尾按 type 字面量分支，逐值对应 L0 实值（28307-28318/29014/29056）② 不能用配置字段（每个 type 的采样表/抬脚/尾窗公式是原版固定分支，配置化=手工抄公式更易偏离）
    const pos = a.type === "jump" ? draft.p : draft.feet[a.i];
    appendHit(draft, {
      kind: a.type,
      foot: a.i,
      power: a.power,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      t: draft.time,
    });
    draft.anchor = draft.feet[a.i].clone();
  }
  if (
    a.landed &&
    a.special === 1 &&
    r < a.land + DEFAULTS.special1GrindWindow
  ) {
    draft.twist =
      Math.sin((r - a.land) * DEFAULTS.special1TwistFreq) * DEFAULTS.special1TwistAmp;
    draft.grind -= dt;
    if (draft.grind <= 0) {
      draft.grind = DEFAULTS.special1GrindInterval;
      const foot = draft.feet[a.i];
      appendHit(draft, {
        kind: KIND.GRIND,
        foot: a.i,
        power: DEFAULTS.special1GrindPower,
        x: foot.x,
        y: foot.y,
        z: foot.z,
        t: draft.time,
        radius:
          draft.h *
          (DEFAULTS.special1GrindRadiusBase +
            DEFAULTS.special1GrindRadiusGain * (r - a.land)),
      });
    }
    return;
  }
  if (a.landed && a.repeat > 0 && r > a.land + DEFAULTS.special2RepeatDelay) {
    a.base.copy(draft.p);
    a.both[0].copy(draft.feet[0]);
    a.both[1].copy(draft.feet[1]);
    a.t = 0;
    a.land = DEFAULTS.special2RepeatLand;
    a.repeat -= 1;
    a.landed = false;
    a.from.copy(draft.feet[a.i]);
    a.power += DEFAULTS.special2PowerGain;
    return;
  }
  // branch-justification: ① 原版 s6 轨迹/落地/收尾按 type 字面量分支，逐值对应 L0 实值（28307-28318/29014/29056）② 不能用配置字段（每个 type 的采样表/抬脚/尾窗公式是原版固定分支，配置化=手工抄公式更易偏离）
  const tail =
    a.type === "jump"
      ? DEFAULTS.jumpTail
      : a.type === "stomp"
        ? DEFAULTS.stompTail
        : DEFAULTS.chargeTail;
  if (a.landed && r > a.land + tail) {
    draft.action = null;
    draft.sample = null;
    stopActionExpression(draft.expression);
  }
}
