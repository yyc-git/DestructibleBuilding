export type ScalarPoint = readonly [number, number];
export type ColorPoint = readonly [number, readonly [number, number, number, number]];

function clamp01(t: number): number {
  if (t < 0) return 0;
  if (t > 1) return 1;
  return t;
}

export function evalScalarCurve(points: readonly ScalarPoint[], t: number): number {
  if (points.length === 0) return 0;
  const tt = clamp01(t);
  if (tt <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 1];
    const p1 = points[i];
    if (tt <= p1[0]) {
      const span = p1[0] - p0[0];
      const u = span > 0 ? (tt - p0[0]) / span : 0;
      return p0[1] + (p1[1] - p0[1]) * u;
    }
  }
  return points[points.length - 1][1];
}

export function evalColorCurve(points: readonly ColorPoint[], t: number): [number, number, number, number] {
  if (points.length === 0) return [0, 0, 0, 0];
  const tt = clamp01(t);
  const lerpTo = (p0: ColorPoint, p1: ColorPoint, u: number): [number, number, number, number] => {
    const c0 = p0[1];
    const c1 = p1[1];
    return [
      c0[0] + (c1[0] - c0[0]) * u,
      c0[1] + (c1[1] - c0[1]) * u,
      c0[2] + (c1[2] - c0[2]) * u,
      c0[3] + (c1[3] - c0[3]) * u,
    ];
  };
  if (tt <= points[0][0]) {
    const c = points[0][1];
    return [c[0], c[1], c[2], c[3]];
  }
  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 1];
    const p1 = points[i];
    if (tt <= p1[0]) {
      const span = p1[0] - p0[0];
      const u = span > 0 ? (tt - p0[0]) / span : 0;
      return lerpTo(p0, p1, u);
    }
  }
  const last = points[points.length - 1][1];
  return [last[0], last[1], last[2], last[3]];
}
