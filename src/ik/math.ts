import { Vector3 } from "three";
import { DEFAULTS } from "./params";

export const WORLD_BOUNDARY = DEFAULTS.worldBoundary;

export const clamp = (x: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, x));

export const lerp = (a: number, b: number, t: number): number => (1 - t) * a + t * b;

export const smoothstep = (x: number, min: number, max: number): number => {
  if (x <= min) return 0;
  if (x >= max) return 1;
  const t = (x - min) / (max - min);
  return t * t * (3 - 2 * t);
};

export const expSmooth = (prev: number, target: number, rate: number, dt: number): number =>
  lerp(prev, target, 1 - Math.exp(-rate * dt));

export const round4 = (x: number): number => Math.round(x * 1e4) / 1e4;

export const wrapAngleDiff = (from: number, to: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

export const F0 = (yaw: number): Vector3 =>
  new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));

export const gi = (yaw: number): Vector3 =>
  new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));

export const As = (a: Vector3, b: Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);

export const clampBoundary = (v: Vector3, limit: number = WORLD_BOUNDARY): Vector3 =>
  new Vector3(clamp(v.x, -limit, limit), v.y, clamp(v.z, -limit, limit));

export const clampBoundaryInPlace = (v: Vector3, limit: number = WORLD_BOUNDARY): Vector3 => {
  v.x = clamp(v.x, -limit, limit);
  v.z = clamp(v.z, -limit, limit);
  return v;
};

export const Qi = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export const cm = (v: { x: number; z: number }): number => Math.atan2(-v.x, -v.z);

export const yawForDirection = (dx: number, dz: number): number =>
  Math.atan2(dx === 0 ? 0 : -dx, dz === 0 ? 0 : -dz);

export const normalizeAdvanceSeconds = (
  value: unknown,
  maxSeconds: number = DEFAULTS.advanceMaxSeconds,
): number => {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const cap =
    Number.isFinite(maxSeconds) && maxSeconds > 0
      ? maxSeconds
      : DEFAULTS.advanceMaxSeconds;
  return Math.min(n, cap);
};

export const advanceSubsteps = (
  value: unknown,
  dt: number = 0.025,
  maxSeconds: number = DEFAULTS.advanceMaxSeconds,
): number[] => {
  if (!Number.isFinite(dt) || dt <= 0) return [];
  const total = normalizeAdvanceSeconds(value, maxSeconds);
  const steps: number[] = [];
  for (let rest = total; rest > 1e-6; rest -= dt) {
    steps.push(Math.min(rest, dt));
  }
  return steps;
};

export const normalizeWalkSteps = (value: unknown): number => {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(50, Math.floor(n));
};

export const normalizeDirection = (input: unknown): { x: number; z: number } => {
  const v = (input ?? {}) as { x?: number; z?: number };
  const x = Number(v.x);
  const z = Number(v.z);
  if (!Number.isFinite(x) || !Number.isFinite(z) || (x === 0 && z === 0)) return { x: 0, z: 1 };
  return { x, z };
};

export const normalizeTarget = (
  input: unknown,
  fallback: { x: number; z: number } = { x: 0, z: 0 },
): { x: number; z: number } => {
  const v = (input ?? {}) as { x?: number; z?: number };
  const x = Number(v.x);
  const z = Number(v.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return { x: fallback.x, z: fallback.z };
  return { x, z };
};
