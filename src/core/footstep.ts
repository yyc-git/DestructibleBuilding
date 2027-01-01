/** 脚步落地事件 / J1.hit 参数公式 / MMD 动画状态机 / 巨大娘单 AABB（纯函数）。 */
import type { ShoeShapeLike } from "../types/arena";

export const DEFAULT_WALK_POWER = 0.015;

export function hitRadius(h: number, power: number): number {
  return h * (0.102 + power * 0.273);
}

export function hitVertical(h: number, d: number, power: number): number {
  return Math.max(d * 0.9, h * (power > 0.35 ? 0.44 : 0.28));
}

export interface HitCenter {
  x: number;
  y: number;
  z: number;
}

export interface BuildHitInput {
  center: HitCenter;
  yaw: number;
  h: number;
  kind: string;
  power: number;
  shoeShape?: ShoeShapeLike | null;
}

export interface BuildHitResult {
  center: HitCenter;
  d: number;
  vertical: number;
  info: { kind: string; height: number; power: number };
  stampArgs: [HitCenter, number, number, number, number, false, string, ShoeShapeLike | null];
}

const DEFAULT_SHOE_SHAPE: ShoeShapeLike = {
  x: 0,
  z: 0,
  width: 1,
  length: 1,
  yaw: 0,
  rows: [],
  pressure: null,
};

export function buildHit(input: BuildHitInput): BuildHitResult {
  const { center, yaw, h, kind, power } = input;
  const d = hitRadius(h, power);
  const vertical = hitVertical(h, d, power);
  const c: HitCenter = { x: center.x, y: 0, z: center.z };
  const shape =
    // branch-justification: 逐字对齐原版 J1.hit（冻结基线 28950）的 grind 分支字面量；口径已冻结，无法配置化
    kind === "grind" ? null : input.shoeShape !== undefined && input.shoeShape !== null ? input.shoeShape : DEFAULT_SHOE_SHAPE;
  const stampArgs: BuildHitResult["stampArgs"] = [c, yaw, h, d, power, false, kind, shape];
  return { center: c, d, vertical, info: { kind, height: h, power }, stampArgs };
}

export interface StepEvent {
  foot: number;
}

export interface StepState {
  stepIndex: number;
  prevPhase: number;
}

export const MAX_STEPS_PER_FRAME = 4;

/** 由 walk 相位推进落地事件：每跨过半个循环触发一次拍地，左右脚交替。 */
export function stepEventsOf(
  state: StepState,
  curPhase: number,
  duration: number,
): { events: StepEvent[]; state: StepState } {
  if (!(duration > 0) || !Number.isFinite(curPhase)) {
    return { events: [], state: { stepIndex: state.stepIndex, prevPhase: curPhase } };
  }
  const prevHalf = state.prevPhase / duration * 2;
  const curHalf = curPhase / duration * 2;
  let stepIndex = state.stepIndex;
  const events: StepEvent[] = [];
  const from = Math.floor(prevHalf + 1e-9);
  const to = Math.floor(curHalf + 1e-9);
  const count = Math.max(0, to - from);
  const emit = Math.min(count, MAX_STEPS_PER_FRAME);
  for (let i = 0; i < emit; i += 1) {
    events.push({ foot: stepIndex % 2 });
    stepIndex += 1;
  }
  return { events, state: { stepIndex, prevPhase: curPhase } };
}

export type AnimName = "idle" | "walk";
export interface AnimState {
  name: AnimName;
}

export function animStateStep(state: AnimState, input: { x: number; z: number }): AnimState {
  const moving = Math.hypot(input.x, input.z) > 1e-6;
  return { name: moving ? "walk" : "idle" };
}

export function animNameOf(state: AnimState): AnimName {
  return state.name;
}

const ANIM_IS_WALK: Record<AnimName, boolean> = { idle: false, walk: true };

/** idle→walk 重启时复位脚步相位（walkAction.reset() 同步）；其余转换保持相位。 */
export function resetWalkPhaseOnRestart(
  prev: AnimName,
  cur: AnimName,
  walkPhase: number,
  state: StepState,
): { walkPhase: number; stepState: StepState } {
  if (!ANIM_IS_WALK[prev] && ANIM_IS_WALK[cur]) {
    return { walkPhase: 0, stepState: { stepIndex: 0, prevPhase: 0 } };
  }
  return { walkPhase, stepState: state };
}

export interface LocalBoxLike {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

export interface HugeAabb {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/** 巨大娘单 AABB：世界轴对齐、不随 yaw 旋转；仅作包围盒/宽相位/展示。 */
export function hugeAabbOf(
  x: number,
  z: number,
  h: number,
  localBox: LocalBoxLike | null,
  rawHeight: number,
): HugeAabb {
  let halfW = 0.22 * h;
  let halfD = 0.22 * h;
  if (localBox && rawHeight > 1e-6) {
    const scale = h / rawHeight;
    halfW = Math.max(Math.abs(localBox.min.x), Math.abs(localBox.max.x)) * scale;
    halfD = Math.max(Math.abs(localBox.min.z), Math.abs(localBox.max.z)) * scale;
  }
  return {
    min: { x: x - halfW, y: 0, z: z - halfD },
    max: { x: x + halfW, y: h, z: z + halfD },
  };
}

export interface NormalizeInput {
  direction: { x: number; z: number } | null | undefined;
}

export function normalizeDirection(input: NormalizeInput | undefined): { x: number; z: number } {
  if (!input || !input.direction) return { x: 0, z: 0 };
  const x = Number.isFinite(input.direction.x) ? input.direction.x : 0;
  const z = Number.isFinite(input.direction.z) ? input.direction.z : 0;
  const len = Math.hypot(x, z);
  if (len <= 1e-9) return { x: 0, z: 0 };
  return { x: x / len, z: z / len };
}

export function normalizeAdvanceSeconds(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.min(10, seconds);
}

export function normalizeWalkSteps(steps: number | undefined): number {
  if (steps === undefined || !Number.isFinite(steps) || steps <= 0) return 1;
  return Math.max(1, Math.min(50, Math.floor(steps)));
}
