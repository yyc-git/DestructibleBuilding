// 变量名保留原版（逐式搬运）
import { RUN_STEP, WALK_STEP, StepKey } from "./tables";
import { clamp, expSmooth, lerp, round4, smoothstep } from "./math";
import { DEFAULTS } from "./params";
import { Gait, StepSample } from "./types";

export const zeroGait = (): Gait => ({ phase: 0, amount: 0, run: 0, turn: 0, rate: 0 });

export function updateGait(
  prev: Gait | null,
  walkPeriod: number | null,
  dt: number,
  speedNorm: number,
  turn: number,
  phaseOpt?: number,
): Gait {
  const s: Gait = prev ? { ...prev } : zeroGait();
  const a = Math.sign(turn) * smoothstep(Math.abs(turn), 0.075, 1.08);
  if (phaseOpt !== undefined) s.phase = round4(phaseOpt);
  const r = speedNorm * ((walkPeriod ?? 0) || DEFAULTS.gaitTau);
  s.amount = round4(
    expSmooth(
      s.amount,
      smoothstep(r, DEFAULTS.gaitAmountTauLow, DEFAULTS.gaitAmountTauHigh),
      DEFAULTS.gaitAmountRate,
      dt,
    ),
  );
  s.run = 0;
  if (Math.abs(s.turn) < 0.012 || s.turn * a < 0) s.rate = 0;
  s.turn = round4(
    expSmooth(
      s.turn,
      a,
      Math.abs(s.turn) > Math.abs(a) ? DEFAULTS.gaitRunRate : DEFAULTS.gaitRunRateFast,
      dt,
    ),
  );
  s.rate = round4(Math.min(1, s.rate + dt * DEFAULTS.gaitRateGain));
  if (Math.abs(s.turn) < 0.001) s.turn = 0;
  if (s.amount < 0.001) s.amount = 0;
  return s;
}

export function sampleStep(foot: 0 | 1, E: number, run: number, quiet = false): StepSample {
  const o = WALK_STEP[foot] as StepKey[];
  const s = RUN_STEP[foot] as StepKey[];
  const a = clamp(E, 0, 1) * (o.length - 1);
  const r = Math.min(o.length - 2, Math.floor(a));
  const l = (u: StepKey[], p: number): number =>
    lerp(u[r][p], u[r + 1][p], a - r) * 1e-4;
  const h = (p: number): number => lerp(l(o, p), l(s, p), run);
  const d = Math.max(0, Math.sin(E * Math.PI));
  const c = smoothstep(E, 0, 1);
  const f = lerp(d ** 1.24, h(1), 0.52) * smoothstep(d, 0, 0.3);
  return {
    forward: lerp(c, h(0), quiet ? 0.23 : 0.56),
    height: f * (quiet ? 0.028 : lerp(0.052, 0.104, run)),
    pitch: h(2) * 0.73,
  };
}
