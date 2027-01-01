export const DEFAULT_RUBBLE_LIMIT = 600;
export const DEFAULT_RUBBLE_INTENSITY = 0.5;

export function normalizeRubbleLimit(limit: unknown, current: number): number {
  return typeof limit === "number" && Number.isFinite(limit) && limit > 0 ? limit : current;
}

export function normalizeRubbleIntensity(intensity: unknown, current: number): number {
  return typeof intensity === "number" && Number.isFinite(intensity) ? intensity : current;
}

export function perHostRubbleLimit(total: number, hostCount: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, hostCount)));
}
