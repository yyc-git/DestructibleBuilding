import { clamp, smoothstep } from "./math";
import { DEFAULTS } from "./params";

export type ExprMorph = "笑い" | "照れ";
export const EXPR_MORPHS = ["まばたき", "笑い", "照れ"] as const;
export type ExprMorphName = (typeof EXPR_MORPHS)[number];
export const EXPR_INDEX: Record<ExprMorphName, number> = {
  まばたき: 0,
  笑い: 1,
  照れ: 2,
};
export type ExprName = "smile" | "blush";
export type ExprBaseName = ExprName | "neutral" | "custom";

export type ActionExprPhase = "delayed" | "in" | "hold" | "out" | "idle";

export interface ActionBinding {
  active: boolean;
  morphIndex: number;
  weight: number;
  fadeInS: number;
  fadeOutS: number;
  delayS: number;
  env: number;
  phase: ActionExprPhase;
  ageS: number;
  outFrom: number;
}

export interface ExpressionState {
  baseName: ExprBaseName;
  base: Float32Array;
  from: Float32Array;
  target: Float32Array;
  fadeT: number;
  fadeDur: number;
  action: ActionBinding;
  blinkT: number;
  blinkWeight: number;
  suppressBlink: boolean;
}

export interface ActionExprBinding {
  morph: ExprMorph;
  weight: number;
  fadeInS: number;
  fadeOutS: number;
}

export type ActionExprKey =
  | "stomp"
  // D26 superseded: palm-slam / handGrab 为内部历史状态机绑定，公共面已停用
  | "palm-slam"
  | "walk"
  | "walkHold"
  | "handGrab";

const EXPR_DEFAULTS: Record<ExprMorph, ActionExprBinding> = {
  笑い: { morph: "笑い", weight: 0.8, fadeInS: 0.15, fadeOutS: 0.35 },
  照れ: { morph: "照れ", weight: 0.9, fadeInS: 0.1, fadeOutS: 0.4 },
};

export const ACTION_EXPR_BINDINGS: Record<ActionExprKey, ActionExprBinding | null> = {
  // superseded sub-fix8 (2026-12-20): 踩踏默认不绑表情（手测：踩踏时闭眼）；stomp 键保留类型兼容，显式 override 仍生效
  stomp: null,
  // D26 superseded: 内部历史绑定（不对外宣称可用）
  "palm-slam": EXPR_DEFAULTS["照れ"],
  walk: null,
  walkHold: null,
  // D26 superseded
  handGrab: null,
};

export function resolveActionExpression(
  key: ActionExprKey,
  override?: string,
): ActionExprBinding | null {
  if (override === "none") return null;
  if (override === "笑い" || override === "照れ") return EXPR_DEFAULTS[override];
  return ACTION_EXPR_BINDINGS[key];
}

function createActionBinding(): ActionBinding {
  return {
    active: false,
    morphIndex: 0,
    weight: 0,
    fadeInS: 0,
    fadeOutS: 0,
    delayS: 0,
    env: 0,
    phase: "idle",
    ageS: 0,
    outFrom: 0,
  };
}

export function createExpressionState(): ExpressionState {
  return {
    baseName: "neutral",
    base: new Float32Array(3),
    from: new Float32Array(3),
    target: new Float32Array(3),
    fadeT: 0,
    fadeDur: 0,
    action: createActionBinding(),
    blinkT: 0,
    blinkWeight: 0,
    suppressBlink: false,
  };
}

export function cloneExpressionState(s: ExpressionState): ExpressionState {
  return {
    baseName: s.baseName,
    base: new Float32Array(s.base),
    from: new Float32Array(s.from),
    target: new Float32Array(s.target),
    fadeT: s.fadeT,
    fadeDur: s.fadeDur,
    action: { ...s.action },
    blinkT: s.blinkT,
    blinkWeight: s.blinkWeight,
    suppressBlink: s.suppressBlink,
  };
}

/** 预设名 → 通道索引/基名（表情集合 = 设计决策的两个：笑い/照れ；+neutral 清空；表驱动避免字面量分支） */
const EXPRESSION_PRESETS: Record<string, { idx: number; base: ExprBaseName }> = {
  smile: { idx: 1, base: "smile" },
  笑い: { idx: 1, base: "custom" },
  blush: { idx: 2, base: "blush" },
  照れ: { idx: 2, base: "custom" },
  neutral: { idx: -1, base: "neutral" },
};

const ACTION_MORPH_INDEX: Record<string, 1 | 2> = { 笑い: 1, 照れ: 2 };

export function setExpression(
  st: ExpressionState,
  name: string,
  weight = 1,
  fadeMs = 0,
  params: typeof DEFAULTS = DEFAULTS,
): boolean {
  if (!Object.prototype.hasOwnProperty.call(EXPRESSION_PRESETS, name)) return false;
  const preset = EXPRESSION_PRESETS[name];
  const idx = preset.idx;
  const baseName: ExprBaseName = preset.base;
  const w = Number.isFinite(weight) ? clamp(weight, 0, 1) : 0;
  const maxMs = Number.isFinite(params.exprFadeMaxMs) ? Math.max(0, params.exprFadeMaxMs) : 0;
  const ms = Number.isFinite(fadeMs) ? clamp(fadeMs, 0, maxMs) : 0;
  st.baseName = baseName;
  st.from.set(st.base);
  st.target.fill(0);
  if (idx === 1 || idx === 2) st.target[idx] = w;
  st.fadeT = 0;
  st.fadeDur = ms / 1000;
  if (st.fadeDur <= 0) {
    st.base.set(st.target);
  }
  return true;
}

export function startActionExpression(
  st: ExpressionState,
  morph: ExprMorph | null,
  weight: number,
  opts: { fadeInS: number; fadeOutS: number; delayS: number },
  _params: typeof DEFAULTS = DEFAULTS,
): void {
  const morphIdx = morph ? ACTION_MORPH_INDEX[morph] : undefined;
  if (morphIdx === undefined) return;
  const a = st.action;
  a.active = true;
  a.morphIndex = morphIdx;
  a.weight = Number.isFinite(weight) ? clamp(weight, 0, 1) : 0;
  a.fadeInS = Number.isFinite(opts.fadeInS) ? Math.max(0, opts.fadeInS) : 0;
  a.fadeOutS = Number.isFinite(opts.fadeOutS) ? Math.max(0, opts.fadeOutS) : 0;
  a.delayS = Number.isFinite(opts.delayS) ? Math.max(0, opts.delayS) : 0;
  a.env = 0;
  a.ageS = 0;
  a.outFrom = 0;
  a.phase = a.delayS > 0 ? "delayed" : "in";
}

export function stopActionExpression(st: ExpressionState): void {
  const a = st.action;
  if (!a.active || a.phase === "out" || a.phase === "idle") return;
  a.outFrom = a.env;
  a.ageS = 0;
  if (a.fadeOutS <= 0) {
    a.active = false;
    a.phase = "idle";
    a.env = 0;
    a.outFrom = 0;
    return;
  }
  a.phase = "out";
}

function tickBlink(st: ExpressionState, dt: number, params: typeof DEFAULTS): void {
  const period = Number.isFinite(params.blinkPeriodS) && params.blinkPeriodS > 0
    ? params.blinkPeriodS
    : 4.0;
  st.blinkT += dt;
  if (st.blinkT >= period) {
    st.blinkT = st.blinkT % period;
  }
  const close = Math.max(0, params.blinkCloseS);
  const hold = Math.max(0, params.blinkHoldS);
  const open = Math.max(0, params.blinkOpenS);
  const t = st.blinkT;
  if (t < close) {
    st.blinkWeight = close > 0 ? smoothstep(t, 0, close) : 1;
  } else if (t < close + hold) {
    st.blinkWeight = 1;
  } else if (t < close + hold + open) {
    const u = open > 0 ? (t - close - hold) / open : 1;
    st.blinkWeight = 1 - smoothstep(u, 0, 1);
  } else {
    st.blinkWeight = 0;
  }
}

function tickAction(st: ExpressionState, dt: number): void {
  const a = st.action;
  if (!a.active) return;
  a.ageS += dt;
  if (a.phase === "delayed") {
    if (a.ageS >= a.delayS) {
      a.phase = "in";
      a.ageS = 0;
      a.env = 0;
    }
    return;
  }
  if (a.phase === "in") {
    if (a.fadeInS <= 0) {
      a.phase = "hold";
      a.env = 1;
      a.ageS = 0;
      return;
    }
    const u = clamp(a.ageS / a.fadeInS, 0, 1);
    a.env = smoothstep(u, 0, 1);
    if (a.ageS >= a.fadeInS) {
      a.phase = "hold";
      a.env = 1;
      a.ageS = 0;
    }
    return;
  }
  if (a.phase === "hold") {
    a.env = 1;
    return;
  }
  if (a.phase === "out") {
    if (a.fadeOutS <= 0) {
      a.active = false;
      a.phase = "idle";
      a.env = 0;
      a.ageS = 0;
      a.outFrom = 0;
      return;
    }
    const u = clamp(a.ageS / a.fadeOutS, 0, 1);
    a.env = a.outFrom * (1 - smoothstep(u, 0, 1));
    if (a.ageS >= a.fadeOutS) {
      a.active = false;
      a.phase = "idle";
      a.env = 0;
      a.ageS = 0;
      a.outFrom = 0;
    }
  }
}

export function tickExpression(
  st: ExpressionState,
  dt: number,
  params: typeof DEFAULTS = DEFAULTS,
): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  if (st.fadeDur > 0) {
    st.fadeT += dt;
    if (st.fadeT >= st.fadeDur) {
      st.fadeT = st.fadeDur;
      st.base.set(st.target);
      st.fadeDur = 0;
    } else {
      const u = smoothstep(st.fadeT / st.fadeDur, 0, 1);
      for (let m = 0; m < 3; m += 1) {
        st.base[m] = st.from[m] + (st.target[m] - st.from[m]) * u;
      }
    }
  }
  tickBlink(st, dt, params);
  tickAction(st, dt);
}

export function computeMorphWeights(
  st: ExpressionState,
  out: Float32Array,
  params: typeof DEFAULTS = DEFAULTS,
): void {
  const final0 = Number.isFinite(st.base[0]) ? clamp(st.base[0], 0, 1) : 0;
  const final1 = Number.isFinite(st.base[1]) ? clamp(st.base[1], 0, 1) : 0;
  const final2 = Number.isFinite(st.base[2]) ? clamp(st.base[2], 0, 1) : 0;
  const out0 = final0;
  const out1 = final1;
  const out2 = final2;
  const a = st.action;
  if (a.active) {
    const act = Number.isFinite(a.env * a.weight) ? clamp(a.env * a.weight, 0, 1) : 0;
    if (a.morphIndex === 1 && act > out1) {
      out[1] = act;
    } else if (a.morphIndex === 2 && act > out2) {
      out[2] = act;
    }
  }
  if (!a.active || (a.morphIndex !== 1 && a.morphIndex !== 2)) {
    out[1] = out1;
    out[2] = out2;
  } else if (a.morphIndex === 1) {
    out[2] = out2;
  } else {
    out[1] = out1;
  }
  const threshold = Number.isFinite(params.blinkSuppressThreshold)
    ? params.blinkSuppressThreshold
    : 0.2;
  const smile = out[1];
  st.suppressBlink = smile > threshold;
  if (st.suppressBlink) {
    out[0] = 0;
  } else {
    const blink = Number.isFinite(st.blinkWeight) ? clamp(st.blinkWeight, 0, 1) : 0;
    out[0] = Math.max(out0, blink);
  }
  if (!Number.isFinite(out[0])) out[0] = 0;
  if (!Number.isFinite(out[1])) out[1] = 0;
  if (!Number.isFinite(out[2])) out[2] = 0;
}
