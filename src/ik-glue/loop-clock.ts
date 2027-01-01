export const LOOP_DT = 0.025;
export const LOOP_WATCHDOG_MS = 250;
export const LOOP_RAF_STALE_MS = 250;
export const LOOP_MAX_CATCHUP_MS = 1000;

const STEP_MS = LOOP_DT * 1000;

export interface LoopClock {
  lastMs: number;
  accMs: number;
  ticking: boolean;
}

export function createLoopClock(nowMs: number): LoopClock {
  return { lastMs: nowMs, accMs: 0, ticking: false };
}

export function resetLoopClock(clock: LoopClock, nowMs: number): void {
  clock.lastMs = nowMs;
  clock.accMs = 0;
  clock.ticking = false;
}

export function advanceLoopClock(clock: LoopClock, nowMs: number): number {
  if (!Number.isFinite(nowMs)) return 0;
  if (clock.ticking) return 0;
  clock.ticking = true;
  const elapsed = Math.min(LOOP_MAX_CATCHUP_MS, Math.max(0, nowMs - clock.lastMs));
  clock.lastMs = nowMs;
  clock.accMs += elapsed;
  const steps = Math.floor(clock.accMs / STEP_MS);
  clock.accMs -= steps * STEP_MS;
  if (clock.accMs < 1e-9) clock.accMs = 0;
  clock.ticking = false;
  return steps;
}
