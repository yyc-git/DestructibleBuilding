import { Vector3 } from "three";
import { F0, clamp, gi, smoothstep } from "./math";
import type { SkillState } from "./skill-state";
import type { StanceState } from "./stance";

export interface CrawlParams {
  rootDropH: number;
  spinePitch: number;
  hipsPitch: number;
  handForwardH: number;
  handSideH: number;
  handLiftH: number;
  footBackH: number;
  footSideH: number;
  stepCycleS: number;
  stepAmpH: number;
}

export const CRAWL_PARAMS: CrawlParams = {
  rootDropH: 0.67,
  spinePitch: 0.72,
  hipsPitch: 0.5,
  handForwardH: 0.27,
  handSideH: 0.21,
  handLiftH: 0.055,
  footBackH: 0.34,
  footSideH: 0.16,
  stepCycleS: 1.6,
  stepAmpH: 0.05,
};

export interface CrawlTargets {
  handL: Vector3;
  handR: Vector3;
  footL: Vector3;
  footR: Vector3;
  rootDrop: number;
  spinePitch: number;
  hipsPitch: number;
}

export function crawlWeight(stance: StanceState): number {
  if (stance.phase === "stable") return stance.id === "crawl" ? 1 : 0;
  const u = clamp(stance.duration > 0 ? stance.t / stance.duration : 1, 0, 1);
  const eased = smoothstep(u, 0, 1);
  if (stance.to === "crawl") return eased;
  if (stance.from === "crawl") return 1 - eased;
  return 0;
}

const TAU = Math.PI * 2;

export function crawlTargets(
  state: SkillState,
  out: CrawlTargets,
  params: CrawlParams = CRAWL_PARAMS,
): CrawlTargets {
  const h = state.h;
  const phase = (state.time / params.stepCycleS) * TAU;
  const fwd = F0(state.yaw);
  const side = gi(state.yaw);
  const cx = state.p.x;
  const cz = state.p.z;
  const writhe = Math.sin(phase) * params.stepAmpH * h;
  const liftL = Math.max(0, Math.sin(phase)) * params.handLiftH * h;
  const liftR = Math.max(0, -Math.sin(phase)) * params.handLiftH * h;
  const footL = Math.sin(phase + Math.PI);
  const footR = Math.sin(phase);
  out.handL
    .set(cx, 0, cz)
    .addScaledVector(fwd, (params.handForwardH + params.stepAmpH * 0.35) * h + writhe)
    .addScaledVector(side, -params.handSideH * h);
  out.handL.y = liftL;
  out.handR
    .set(cx, 0, cz)
    .addScaledVector(fwd, (params.handForwardH + params.stepAmpH * 0.35) * h - writhe)
    .addScaledVector(side, params.handSideH * h);
  out.handR.y = liftR;
  out.footL
    .set(cx, 0, cz)
    .addScaledVector(fwd, -params.footBackH * h - footL * params.stepAmpH * h)
    .addScaledVector(side, -params.footSideH * h);
  out.footL.y = Math.max(0, -footL) * params.handLiftH * 0.5 * h;
  out.footR
    .set(cx, 0, cz)
    .addScaledVector(fwd, -params.footBackH * h - footR * params.stepAmpH * h)
    .addScaledVector(side, params.footSideH * h);
  out.footR.y = Math.max(0, -footR) * params.handLiftH * 0.5 * h;
  out.rootDrop = params.rootDropH * h;
  out.spinePitch = params.spinePitch;
  out.hipsPitch = params.hipsPitch;
  return out;
}

export function createCrawlTargets(): CrawlTargets {
  return {
    handL: new Vector3(),
    handR: new Vector3(),
    footL: new Vector3(),
    footR: new Vector3(),
    rootDrop: 0,
    spinePitch: 0,
    hipsPitch: 0,
  };
}
