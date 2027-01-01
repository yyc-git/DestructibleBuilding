import { Vector3 } from "three";
import { F0, gi } from "./math";
import { DEFAULTS } from "./params";
import { createStanceState, StanceState } from "./stance";
import { FootIndex, Gait } from "./types";
import type { ArmSide } from "./arm-ik";
import { SlamState, createSlamState } from "./slam";
import { ExpressionState, createExpressionState } from "./expression";

export const KIND = {
  STOMP: "stomp",
  WALK: "walk",
  CHARGE: "charge",
  JUMP: "jump",
  GRIND: "grind",
} as const;

export type HitKind = (typeof KIND)[keyof typeof KIND];

export interface WalkState {
  i: FootIndex;
  from: Vector3;
  dest: Vector3;
  t: number;
  period: number;
  quiet: boolean;
}

export type ActionType = "stomp" | "charge" | "jump";

export interface ActionState {
  type: ActionType;
  i: FootIndex;
  t: number;
  heldTime: number;
  power: number;
  held: boolean;
  goal: Vector3;
  from: Vector3;
  base: Vector3;
  both: [Vector3, Vector3];
  land: number;
  tail: number;
  releaseAt: number;
  releaseTime: number;
  mix: number;
  landed: boolean;
  firstPerson: boolean;
  turning: boolean;
  heading: number;
  pitch: number;
  travel: Vector3;
  repeat: number;
  special?: number;
}

export interface WalkSession {
  mode: "direction" | "target";
  dirX: number;
  dirZ: number;
  targetX: number;
  targetZ: number;
  steps: number;
  goalCount: number;
  released: boolean;
  hitable?: boolean;
  hold?: boolean;
}

export interface HitEvent {
  kind: HitKind;
  foot: FootIndex;
  power: number;
  x: number;
  y: number;
  z: number;
  t: number;
  radius?: number;
}

// D26 superseded: 手抓内部历史状态字段（公共面已摘除）
export interface GrabState {
  active: boolean;
  side: ArmSide;
  t: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  releasing: boolean;
  releaseT: number;
  releaseEase: number;
  ease: number;
  fingerCurl: number;
}

export function createGrabState(): GrabState {
  return {
    active: false,
    side: "right",
    t: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    releasing: false,
    releaseT: 0,
    releaseEase: 0,
    ease: 0,
    fingerCurl: 0,
  };
}

export interface SkillState {
  h: number;
  worldBoundary: number;
  walkSpeedFactor: number;
  p: Vector3;
  yaw: number;
  heading: number;
  inputYaw: number;
  feet: [Vector3, Vector3];
  last: FootIndex;
  next: FootIndex;
  velocity: Vector3;
  settle: boolean;
  swing: number;
  gait: Gait | null;
  walk: WalkState | null;
  action: ActionState | null;
  session: WalkSession | null;
  time: number;
  hits: HitEvent[];
  walkCount: number;
  twist: number;
  tilt: number;
  sample: Record<string, Vector3> | null;
  lookPoint?: Vector3 | null;
  anchor: Vector3 | null;
  grind: number;
  dragActive: boolean;
  stance: StanceState;
  // D26 superseded: slam/grab 为内部历史状态字段（不再对外暴露）
  slam: SlamState;
  grab: GrabState;
  expression: ExpressionState;
}

export function computeStanceFeet(
  p: Vector3,
  yaw: number,
  h: number,
): [Vector3, Vector3] {
  const side = gi(yaw);
  const front = F0(yaw);
  const make = (t: 0 | 1): Vector3 =>
    p
      .clone()
      .addScaledVector(side, (t ? 1 : -1) * h * DEFAULTS.stanceSide)
      .addScaledVector(front, (t ? 1 : -1) * h * DEFAULTS.stanceFront)
      .setY(0);
  return [make(0), make(1)];
}

export function createSkillState(opts?: {
  h?: number;
  p?: Vector3;
  yaw?: number;
  worldBoundary?: number;
  walkSpeedFactor?: number;
}): SkillState {
  const h = opts?.h ?? DEFAULTS.height;
  const p = opts?.p ? opts.p.clone() : new Vector3(0, 0, 0);
  const yaw = opts?.yaw ?? 0;
  return {
    h,
    worldBoundary: opts?.worldBoundary ?? DEFAULTS.worldBoundary,
    walkSpeedFactor: opts?.walkSpeedFactor ?? DEFAULTS.walkSpeedFactor,
    p,
    yaw,
    heading: yaw,
    inputYaw: yaw,
    feet: computeStanceFeet(p, yaw, h),
    last: 0,
    next: 1,
    velocity: new Vector3(0, 0, 0),
    settle: false,
    swing: 0,
    gait: null,
    walk: null,
    action: null,
    session: null,
    time: 0,
    hits: [],
    walkCount: 0,
    twist: 0,
    tilt: 0,
    sample: null,
    anchor: null,
    grind: 0,
    dragActive: false,
    stance: createStanceState(),
    slam: createSlamState(),
    grab: createGrabState(),
    expression: createExpressionState(),
  };
}

export function appendHit(state: SkillState, event: HitEvent): void {
  state.hits.push(event);
  if (event.kind === KIND.WALK) state.walkCount += 1;
  while (state.hits.length > DEFAULTS.hitsMax) state.hits.shift();
}
