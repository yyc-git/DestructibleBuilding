import { Vector3 } from "three";
import { DEFAULTS } from "./params";
import type { PlayerState } from "./player";
import type { FootIndex } from "./types";
import type { SkillState } from "./skill-state";

export interface AimDescriptor {
  visible: boolean;
  pos: Vector3;
  yaw: number;
  h: number;
  radius: number;
  danger: boolean;
  foot: FootIndex;
  power: number;
  both: [Vector3, Vector3] | null;
  soleVisible: [boolean, boolean];
}

export function computeAim(
  state: SkillState,
  player: PlayerState,
): AimDescriptor | null {
  const a = state.action;
  const h = state.h;
  // branch-justification: ① 原版 giant() 拖脚/碾压分支每 tick 调 fx.aim 支撑脚描述子（29196-29206），无 action 时 step+Shift/Ctrl 优先于无 idle 预览（29216 仅 action 未落地）② 仅此一种非动作描述子，无配置维度
  if (
    !a &&
    !state.walk &&
    state.dragActive &&
    player.step &&
    (player.keys.has("ShiftLeft") || player.keys.has("ControlLeft"))
  ) {
    return {
      visible: true,
      pos: state.feet[state.last].clone(),
      yaw: state.yaw + state.twist,
      h,
      radius: h * DEFAULTS.aimRadiusDrag,
      danger: false,
      foot: state.last,
      power: 0,
      both: null,
      soleVisible: [state.last === 0, state.last === 1],
    };
  }
  if (!a || a.landed) return null;
  // branch-justification: ① 原版 fx.aim 调用实值按 type 逐分支：jump 传 both，其余 type 不传（原版 29216-29228）② 不能配置化：各 type 的 radius/power/both 语义不同，配置化=手工抄更易偏离
  const both = a.type === "jump" ? a.both : null;
  return {
    visible: true,
    pos: a.goal.clone(),
    yaw: a.heading,
    h,
    radius: h * (DEFAULTS.aimRadiusBase + DEFAULTS.aimRadiusPower * a.power),
    danger: false,
    foot: a.i,
    // branch-justification: ① 原版 fx.aim 调用实值按 type 逐分支：charge 才传 power，其余 type 传 0（原版 29216-29228）② 不能配置化：各 type 的 radius/power/both 语义不同，配置化=手工抄更易偏离
    power: a.type === "charge" ? a.power : 0,
    both: both ? [both[0].clone(), both[1].clone()] : null,
    soleVisible: both ? [true, true] : [a.i === 0, a.i === 1],
  };
}
