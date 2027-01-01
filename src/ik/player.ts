import { Vector3 } from "three";
import { clamp, F0, gi } from "./math";
import { DEFAULTS } from "./params";
import { SkillState } from "./skill-state";
import type { FootIndex } from "./types";
import {
  beginPlayerAction,
  centerFeet,
  cloneSkillState,
  playerSpecial as playerSpecialSkill,
  releaseCharge,
  tickSkills,
} from "./skills";
import type { HitEvent } from "./skill-state";

export const STEP_NOTIFY_ON = "G 模式  ·  瞄准地面，按住左键抬脚，松开落下";
export const STEP_NOTIFY_OFF = "第三人称  ·  WASD 移动";

export interface WheelState {
  x: number;
  y: number;
  picked: number;
}

export interface TouchAxis {
  x: number;
  z: number;
  run: boolean;
}

export interface PlayerState {
  yaw: number;
  pitch: number;
  step: boolean;
  sensitivity: number;
  eye: number;
  keys: Set<string>;
  wheel: WheelState | null;
  touchAxis: TouchAxis;
}

export interface PlayerActionResult {
  state: SkillState;
  started: boolean;
  message?: string;
}

export function createPlayerState(opts?: {
  yaw?: number;
  pitch?: number;
  step?: boolean;
  sensitivity?: number;
  eye?: number;
}): PlayerState {
  return {
    yaw: opts?.yaw ?? 0,
    pitch: opts?.pitch ?? DEFAULTS.thirdPitchSlot1,
    step: opts?.step ?? false,
    sensitivity: opts?.sensitivity ?? 1,
    eye: opts?.eye ?? DEFAULTS.eye,
    keys: new Set<string>(),
    wheel: null,
    touchAxis: { x: 0, z: 0, run: false },
  };
}

export function lookDragScale(innerW: number, innerH: number): number {
  return (
    DEFAULTS.touchLookBase *
    Math.min(DEFAULTS.touchLookMaxScale, DEFAULTS.touchLookRefPx / Math.min(innerW, innerH))
  );
}

export function moveInput(player: PlayerState, yaw: number = player.yaw): Vector3 {
  const t = player.touchAxis;
  // branch-justification: 原版 moveInput touchAxis 非零时优先于 WASD（29161-29169）；仅触屏摇杆激活时进入
  if (t.x || t.z) {
    return F0(yaw).multiplyScalar(t.z).addScaledVector(gi(yaw), t.x);
  }
  const n = (code: string): number => (player.keys.has(code) ? 1 : 0);
  return F0(yaw)
    .multiplyScalar(n("KeyW") - n("KeyS"))
    .addScaledVector(gi(yaw), n("KeyD") - n("KeyA"))
    .normalize();
}

export function stepStickLook(
  state: SkillState,
  player: PlayerState,
  dx: number,
  dy: number,
): SkillState {
  // branch-justification: 原版 step 模式摇杆=拖脚而非平移（31897-31914）；仅 step 模式进入
  if (!player.step) return state;
  let s = state;
  if (!player.keys.has("ShiftLeft")) {
    s = playerKeyDown(s, player, "ShiftLeft").state;
  }
  playerLook(s, player, dx, dy);
  return s;
}

export function wheelPick(x: number, y: number): number {
  return ((Math.round(Math.atan2(x, -y) / (Math.PI * 0.4)) + 5) % 5) as number;
}

export function playerLook(
  state: SkillState,
  player: PlayerState,
  dx: number,
  dy: number,
): boolean {
  // branch-justification: ① 原版 look 拖脚分支条件：step && !action && (ShiftLeft||ControlLeft)（28629-28633）② 仅该按键+模式组合进入，非配置维度
  if (
    player.step &&
    !state.action &&
    (player.keys.has("ShiftLeft") || player.keys.has("ControlLeft"))
  ) {
    if (player.keys.has("ShiftLeft")) {
      const h = state.h;
      const s = state.feet[state.last];
      const anchor = state.anchor ?? s.clone();
      const r = s
        .clone()
        .addScaledVector(gi(state.yaw), dx * h * DEFAULTS.dragMoveScale)
        .addScaledVector(F0(state.yaw), -dy * h * DEFAULTS.dragMoveScale);
      const other = state.feet[1 - state.last];
      const side = gi(state.yaw);
      const dir = state.last ? 1 : -1;
      const c = r
        .sub(anchor)
        .clampLength(0, DEFAULTS.dragAnchorRadius * h)
        .add(anchor)
        .sub(other);
      const lateral = c.dot(side) * dir;
      if (lateral < h * DEFAULTS.dragSideMin) {
        c.addScaledVector(side, dir * (h * DEFAULTS.dragSideMin - lateral));
      }
      s.copy(c.clampLength(0, DEFAULTS.dragFootRadius * h).add(other));
      state.p.copy(centerFeet(state.feet, state.action));
    }
    state.twist = clamp(
      state.twist + dx * DEFAULTS.dragTwistGain,
      -DEFAULTS.dragTwistMax,
      DEFAULTS.dragTwistMax,
    );
    return true;
  }
  player.yaw -= dx * DEFAULTS.lookYawRate * player.sensitivity;
  const min = player.step ? DEFAULTS.stepPitchMin : DEFAULTS.thirdPitchMin;
  const max = player.step ? DEFAULTS.stepPitchMax : DEFAULTS.thirdPitchMax;
  player.pitch = clamp(
    player.pitch - dy * DEFAULTS.lookPitchRate * player.sensitivity,
    min,
    max,
  );
  return true;
}

export function playerPointerLook(
  state: SkillState,
  player: PlayerState,
  dx: number,
  dy: number,
): boolean {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;
  if (Math.max(Math.abs(dx), Math.abs(dy)) * player.sensitivity > DEFAULTS.lookMaxMagnitude) {
    return false;
  }
  return playerLook(state, player, dx, dy);
}

export function playerWheelOpen(state: SkillState, player: PlayerState): boolean {
  if (player.wheel || state.action || state.walk) return false;
  player.wheel = { x: 0, y: -1, picked: 0 };
  return true;
}

export function playerWheelMove(player: PlayerState, dx: number, dy: number): boolean {
  if (!player.wheel) return false;
  player.wheel.x += dx;
  player.wheel.y += dy;
  player.wheel.picked = wheelPick(player.wheel.x, player.wheel.y);
  return true;
}

export function playerWheelClose(player: PlayerState): void {
  player.wheel = null;
}

export function playerWheelRelease(
  state: SkillState,
  player: PlayerState,
): { state: SkillState; picked: number; started: boolean } {
  if (!player.wheel) return { state, picked: -1, started: false };
  const picked = player.wheel.picked;
  playerWheelClose(player);
  const r = playerSpecialSkill(state, player, picked);
  return { state: r.state, picked, started: r.started };
}

export function playerPress(
  state: SkillState,
  player: PlayerState,
  button: number,
): PlayerActionResult {
  if (player.wheel) {
    if (button === 2) playerWheelClose(player);
    return { state, started: false };
  }
  if (button === 1) {
    playerWheelOpen(state, player);
    return { state, started: false };
  }
  if (button === 0) return beginPlayerAction(state, player, "charge");
  if (button === 2) return beginPlayerAction(state, player, "stomp", { foot: state.next });
  return { state, started: false };
}

export function playerRelease(
  state: SkillState,
  player: PlayerState,
): { state: SkillState; released: boolean } {
  const r = releaseCharge(state, { yaw: player.yaw, pitch: player.pitch });
  return { state: r.state, released: r.released };
}

export function playerBlur(
  state: SkillState,
  player: PlayerState,
): { state: SkillState; released: boolean } {
  player.keys.clear();
  if (state.action?.held) return playerRelease(state, player);
  return { state, released: false };
}

export function playerKeyDown(
  state: SkillState,
  player: PlayerState,
  code: string,
  opts?: { repeat?: boolean },
): PlayerActionResult {
  if (
    opts?.repeat &&
    (code === "KeyR" ||
      code === "KeyE" ||
      code === "Space" ||
      code === "KeyG" ||
      code === "ShiftLeft" ||
      code === "ControlLeft")
  ) {
    return { state, started: false };
  }
  if (code === "KeyG") {
    const r = playerToggleStep(state, player);
    return { state: r.state, started: false, message: r.message };
  }
  player.keys.add(code);
  if (code === "KeyE") return beginPlayerAction(state, player, "stomp", { foot: 1 });
  if (code === "KeyR") return beginPlayerAction(state, player, "stomp", { foot: 0 });
  if (code === "Space") return beginPlayerAction(state, player, "jump");
  if (code === "ShiftLeft" || code === "ControlLeft") {
    const s = tickCloneForAnchor(state);
    s.anchor = s.feet[s.last].clone();
    return { state: s, started: false };
  }
  return { state, started: false };
}

function tickCloneForAnchor(state: SkillState): SkillState {
  return {
    ...state,
    p: state.p.clone(),
    feet: [state.feet[0].clone(), state.feet[1].clone()],
    velocity: state.velocity.clone(),
    swing: state.swing,
    anchor: state.anchor ? state.anchor.clone() : null,
  };
}

export function playerKeyUp(player: PlayerState, code: string): void {
  player.keys.delete(code);
}

export function playerSpecial(
  state: SkillState,
  player: PlayerState,
  e: number,
): PlayerActionResult {
  return playerSpecialSkill(state, player, e);
}

export function playerToggleStep(
  state: SkillState,
  player: PlayerState,
): { state: SkillState; toggled: boolean; message: string } {
  let cur = state;
  if (cur.action?.held) cur = releaseCharge(cur, { yaw: player.yaw, pitch: player.pitch }).state;
  player.step = !player.step;
  player.pitch = player.step ? DEFAULTS.stepPitch : DEFAULTS.thirdPitchSlot1;
  const s = cloneSkillState(cur);
  s.heading = s.yaw;
  if (s.walk) s.walk = { ...s.walk, from: s.walk.from.clone(), dest: s.walk.dest.clone(), quiet: true };
  return {
    state: s,
    toggled: true,
    message: player.step ? STEP_NOTIFY_ON : STEP_NOTIFY_OFF,
  };
}

export function tickPlayer(
  state: SkillState,
  player: PlayerState,
  dt: number,
): { state: SkillState; events: HitEvent[] } {
  const aim = {
    yaw: player.yaw,
    pitch: player.pitch,
    step: player.step,
    eye: player.eye,
  };
  if (player.step) {
    return tickSkills(state, dt, undefined, aim, {
      camYaw: player.yaw,
      shift: player.keys.has("ShiftLeft"),
      control: player.keys.has("ControlLeft"),
    });
  }
  const input = moveInput(player);
  const moveOverride = input.lengthSq() > 0 ? input : undefined;
  return tickSkills(state, dt, moveOverride, aim);
}
