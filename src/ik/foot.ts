// 变量名保留原版（逐式搬运）
import { FootOrientInput, FootOrientResult } from "./types";
import { clamp, F0, lerp, smoothstep, wrapAngleDiff } from "./math";
import { sampleStep } from "./gait";

export function solveFootOrientation(input: FootOrientInput): FootOrientResult {
  const side = input.side;
  const h = input.h;
  const feet = input.feet[side];

  const pe = input.last === side && input.twist ? input.twist : 0;
  let gt = input.last === side && input.tilt ? input.tilt : 0;

  if (input.walking) {
    const zn = feet.clone().sub(input.p).dot(F0(input.yaw)) / h;
    let Ot = clamp(-zn * 3, -0.23, 0.36);
    if (input.gait && feet.y > 0) {
      const Ke = clamp(input.gait.phase * 2 - side, 0, 1);
      const pitch = sampleStep(side, Ke, input.gait.run).pitch;
      Ot = lerp(Ot, pitch, input.gait.amount * 0.7);
    }
    gt += Ot * clamp(feet.y / (h * 0.035), 0, 1);
  }

  const nt = input.yaw + Math.PI;
  const ue = wrapAngleDiff(input.plantYaw, nt);
  const Vi = clamp(feet.y / (h * 0.022), 0, 1);
  const rate = input.walking ? 1.2 + 36 * Vi : 22;
  const plantYaw = nt - clamp(ue, -0.28, 0.28) * Math.exp(-input.dt * rate);

  return {
    tilt: gt,
    yaw: plantYaw + pe,
    plantYaw,
  };
}
