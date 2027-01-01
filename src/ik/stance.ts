import { DEFAULTS } from "./params";

export type StanceId = "stand" | "crawl";
export type StancePhase = "stable" | "transition";

export interface StanceState {
  id: StanceId;
  phase: StancePhase;
  from: StanceId;
  to: StanceId;
  t: number;
  duration: number;
}

export interface StanceGuard {
  busy?: boolean;
  walking?: boolean;
}

export interface StanceContactPoint {
  bone: string;
  proxy: string;
  mode: "ik" | "kinematic" | "ground";
}

export interface StanceSpec {
  id: StanceId;
  blendMs: number;
  contactPoints: Record<string, StanceContactPoint>;
  ikTargets: string[];
  ikOverrideBones: string[];
}

export const STANCE_TRANSITION_S = 2.0;

export const STANCE_SPECS: Record<StanceId, StanceSpec> = {
  stand: {
    id: "stand",
    blendMs: Math.round(DEFAULTS.stanceBlendS * 1000),
    contactPoints: {
      footL: { bone: "左足首", proxy: "footL", mode: "ik" },
      footR: { bone: "右足首", proxy: "footR", mode: "ik" },
    },
    // D26 superseded: 已移除 handGrab 目标
    ikTargets: ["左足ＩＫ", "右足ＩＫ", "左つま先ＩＫ", "右つま先ＩＫ", "footL", "footR"],
    ikOverrideBones: [],
  },
  crawl: {
    id: "crawl",
    blendMs: Math.round(DEFAULTS.stanceBlendS * 1000),
    contactPoints: {
      handL: { bone: "左手首", proxy: "左中指３", mode: "ground" },
      handR: { bone: "右手首", proxy: "右中指３", mode: "ground" },
      footL: { bone: "左足首", proxy: "footL", mode: "ik" },
      footR: { bone: "右足首", proxy: "footR", mode: "ik" },
      kneeL: { bone: "左ひざ", proxy: "kneeL", mode: "kinematic" },
      kneeR: { bone: "右ひざ", proxy: "kneeR", mode: "kinematic" },
    },
    // D26 superseded: 已移除 palm-slam 目标
    ikTargets: ["handL", "handR", "footL", "footR"],
    ikOverrideBones: [
      "左足",
      "右足",
      "左ひざ",
      "右ひざ",
      "左足首",
      "右足首",
      "左腕",
      "右腕",
      "左ひじ",
      "右ひじ",
      "左手首",
      "右手首",
    ],
  },
};

export function createStanceState(): StanceState {
  return {
    id: "stand",
    phase: "stable",
    from: "stand",
    to: "stand",
    t: 0,
    duration: 0,
  };
}

function isStanceId(value: unknown): value is StanceId {
  return value === "stand" || value === "crawl";
}

export function beginStance(
  state: StanceState,
  target: StanceId,
  guard?: StanceGuard,
): boolean {
  if (!isStanceId(target)) return false;
  // branch-justification: StancePhase 是联合枚举（stable/transition），仅 stable 可开始过渡，状态机不变式必须按枚举判定
  if (state.phase !== "stable") return false;
  if (target === state.id) return false;
  if (guard && (guard.busy || guard.walking)) return false;
  state.phase = "transition";
  state.from = state.id;
  state.to = target;
  state.t = 0;
  state.duration = STANCE_TRANSITION_S;
  return true;
}

export function tickStance(state: StanceState, dt: number): StanceState {
  if (!Number.isFinite(dt) || dt <= 0) return state;
  // branch-justification: StancePhase 联合枚举（stable/transition），只有 transition 相位才推进过渡计时，属状态机枚举
  if (state.phase !== "transition") return state;
  state.t += dt;
  if (state.t >= state.duration - 1e-9) {
    state.t = state.duration;
    state.id = state.to;
    state.phase = "stable";
  }
  return state;
}
