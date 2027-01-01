/**
 * Vendor rooftop props: `Oy` (rooftop attachment/landmark) + `n5` 12 prop geometries + `qy`.
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split L1183-1198 color consts + Pe/Ia helpers, L1199 `o4` ring loft, L1200 `wf` fan/flower,
 *   L1201-1212 `zy/Sy/Cy/Ay/Ty/Py/Iy/Ey/Ly/Ry/jy/By` (belfry/pagoda/lookout/skyTruss/
 *   flowerRail/pavilion/florist/shade/izakaya/arcade/brackets/pendant), L1213 `Ny` leaf
 *   (base.ts createLeafGeometry), L1214 `n5` map, L1215 `qy` prop materials,
 *   L1216 `Oy` rooftop landmarks.
 *
 * branch-justification: ①本文件 `Oy` 的分支判别字段（district neon/sakura、kind h/D、retail、
 *   style 1/2/5、design 12、back）与 n5 道具名是冻结 oracle 的数据口径字面量；②改成配置字段
 *   会偏离 GEN_FULL 48/48 digest 与 8 组 params 对拍。
 *
 * License note: geometry recipes/constants from the original bundle for internal alignment
 * verification (D4); replace before public release.
 */
import { BufferGeometry, Color, DoubleSide, MeshLambertMaterial, Vector3, type Material } from "three";
import type { Block } from "../types";
import type { GenApi } from "../building/api";
import { buildColoredGeometry, type ColoredGeometryBuilder, type ColorValue } from "../geom/base";

const _i = Math.sin;
const Ls = Math.cos;
const Z0 = Math.PI;
const Qn = Z0 * 2;
type Pos3 = [number, number, number];

const ve = 2372425;
const Ze = 5336192;
const v1 = 3764618;
const yt = 14787927;
const ji = 16772817;
const v0 = 1140334;
const Ps = 7814700;
const i5 = 13055799;
const s5 = 16777215;
const Hn = new Color(3530495).multiplyScalar(3.4);
const e1 = new Color(16757058).multiplyScalar(2);

/** Vendor `Pe(angle, radius, y)`: [r*sin, y, r*cos]. */
const Pe = (i: number, e: number, t: number): Pos3 => [e * _i(i), t, e * Ls(i)];

type TriFn = (c: ColorValue, a: Vector3, b: Vector3, d: Vector3) => void;
type RodFn = (c: ColorValue, from: Pos3, to: Pos3, r: number, rt?: number) => void;

/** Vendor `Ia(tri, color, t, s, n, o)`: quad = 2 triangles. */
function Ia(tri: TriFn, color: ColorValue, t: Pos3, s: Pos3, n: Pos3, o: Pos3): void {
  tri(color, new Vector3(...t), new Vector3(...s), new Vector3(...n));
  tri(color, new Vector3(...t), new Vector3(...n), new Vector3(...o));
}

type Ring = [number, number];

/** Vendor `o4({tri}, segments, profile, colors)`: lathed ring loft. */
function o4(ctx: { tri: TriFn }, segments: number, profile: Ring[], colors: ColorValue[]): void {
  for (let n = 1; n < profile.length; n += 1) {
    const [o, a] = profile[n - 1];
    const [r, l] = profile[n];
    for (let c = 0; c < segments; c += 1) {
      const d = (Qn * c) / segments;
      const h = (Qn * (c + 1)) / segments;
      Ia(ctx.tri, colors[n - 1], Pe(d, a, o), Pe(h, a, o), Pe(h, l, r), Pe(d, l, r));
    }
  }
}

interface WfCtx {
  tri: TriFn;
  rod: RodFn;
}

/** Vendor `wf`: 36-segment radial fan/flower wreath at y=s. */
function wf(ctx: WfCtx, t: number, s: number, n: number, o: number): void {
  const a = (l: number, c: number, d: number): Pos3 => [(n + d) * _i(t) + l * Ls(t), s + c, (n + d) * Ls(t) - l * _i(t)];
  const r = (l: number, c: number, d: number): Pos3 => a(_i(l) * c * o, Ls(l) * c * o, d);
  for (let l = 0; l < 36; l += 1) {
    const c = (Qn * l) / 36;
    const d = (Qn * (l + 1)) / 36;
    ctx.tri(ve, new Vector3(...a(0, 0, 0.07)), new Vector3(...r(d, 0.95, 0.07)), new Vector3(...r(c, 0.95, 0.07)));
    Ia(ctx.tri, yt, r(c, 1, 0), r(d, 1, 0), r(d, 0.93, 0.09), r(c, 0.93, 0.09));
    if (l % 3 === 0) ctx.rod(ji, r(c, 0.69, 0.09), r(c, 0.84, 0.09), 0.031 * o);
  }
  for (const [l, c] of [
    [-1.18, 0.56],
    [0.53, 0.78],
  ] as Ring[]) {
    ctx.rod(e1, r(l, -0.11, 0.12), r(l, c, 0.12), 0.048 * o, 0.021 * o);
  }
}

/** Vendor `zy`: belfry. */
function zy(i: ColoredGeometryBuilder): void {
  const { box: e, rod: t } = i;
  e(v0, 0, 2.41, 0, 3.32, 4.82, 3.32);
  for (const s of [0.12, 0.48, 1.34, 4.37, 4.71]) e(s === 0.48 || s === 4.37 ? yt : ji, 0, s, 0, 3.8, 0.17, 3.8);
  for (let s = 0; s < 4; s += 1) {
    const n = (Z0 * s) / 2;
    wf(i, n, 2.83, 1.68, 1.32);
    const o = s % 2 ? 1.67 : -1.67;
    const a = s < 2 ? -1.67 : 1.67;
    e(ji, o, 2.39, a, 0.23, 4.54, 0.23);
    e(yt, o, 4.97, a, 0.12, 0.71, 0.12);
  }
  o4(
    i,
    24,
    [
      [4.74, 1.83],
      [5.13, 1.28],
      [6.31, 1.28],
      [6.35, 1.67],
      [6.58, 1.46],
      [6.95, 1.29],
      [7.42, 0.76],
      [7.85, 0.24],
      [8.1, 0],
    ],
    [v0, v1, yt, v0, 3773066, v0, 1140072, yt],
  );
  for (let s = 0; s < 12; s += 1) {
    const n = (Qn * s) / 12;
    t(ji, Pe(n, 1.32, 5), Pe(n, 1.32, 6.37), 0.064);
    t(yt, Pe(n, 1.65, 6.4), Pe(n, 0.23, 7.84), 0.037);
  }
  t(yt, [0, 7.68, 0], [0, 9.52, 0], 0.14, 0.016);
}

/** Vendor `Sy`: pagoda. */
function Sy(i: ColoredGeometryBuilder): void {
  const { box: e, tri: t, rod: s } = i;
  e(ve, 0, 0.05, 0, 4.36, 0.18, 4.36);
  e(yt, 0, 0.18, 0, 4.21, 0.086, 4.21);
  for (let n = 0; n < 3; n += 1) {
    const o = n * 2.03;
    const a = 2.69 - n * 0.48;
    const r = a - 0.91;
    e(Ps, 0, o + 0.78, 0, 2 * r, 1.56, 2 * r);
    for (let l = 0; l < 4; l += 1) {
      const c = (l * Z0) / 2;
      const d = (h: number, f: number, u: number): Pos3 => [Ls(c) * h + _i(c) * u, o + f, Ls(c) * u - _i(c) * h];
      Ia(t, 16756832, d(-r, 0.28, r + 0.03), d(r, 0.28, r + 0.03), d(r, 1.31, r + 0.03), d(-r, 1.31, r + 0.03));
      for (let h = -4; h <= 4; h += 1) {
        s(i5, d((h * r) / 4, 0.17, r + 0.08), d((h * r) / 4, 1.47, r + 0.08), h % 4 ? 0.036 : 0.09);
        s(Ps, d((h * r) / 4, 1.08, r + 0.07), d((h * r) / 4, 1.53, r + 0.74), 0.047);
      }
      for (const h of [0.32, 1.02, 1.19]) s(Ps, d(-r, h, r + 0.09), d(r, h, r + 0.09), 0.025);
      for (let h = -5; h < 5; h += 1) {
        const f = (u: number, p: number): Pos3 => d((u * p) / 5, 1.38 + 0.34 * (u / 5) ** 4 + (a - p) * 0.51, p);
        Ia(t, ve, f(h, a), f(h + 1, a), f(h + 1, a - 1.36), f(h, a - 1.36));
        s(Ze, f(h, a), f(h, a - 1.36), 0.048);
        s(i5, f(h, a), f(h + 1, a), 0.095);
      }
      s(yt, d(a, 1.71, a), d(a, 2.14, a), 0.081, 0.012);
    }
  }
  o4(
    i,
    8,
    [
      [5.96, 0.67],
      [6.53, 0.24],
      [6.64, 0.45],
      [6.94, 0.13],
      [8.17, 0],
    ],
    [ve, yt, yt, yt],
  );
}

/** Vendor `Cy`: lookout. */
function Cy(i: ColoredGeometryBuilder): void {
  const { rod: e, path: t } = i;
  o4(
    i,
    32,
    [
      [0, 2],
      [0.52, 2.55],
      [0.79, 1.73],
      [4.05, 1.73],
      [4.29, 3.1],
      [4.5, 3.1],
      [4.8, 2.18],
      [7.6, 2.18],
      [9.26, 4.98],
      [9.54, 5.13],
      [9.71, 5.13],
      [9.82, 4.75],
      [11.67, 5.09],
      [11.78, 5.39],
      [12.16, 5.39],
      [12.39, 4.82],
      [12.39, 2.2],
      [13.28, 1.67],
      [13.28, 0],
    ],
    [Ze, ve, v1, ve, Hn, Ze, ve, Ze, ve, Hn, ve, v1, Hn, ve, Ze, ve, Ze, ve],
  );
  for (let s = 0; s < 32; s += 1) {
    const n = (Qn * s) / 32;
    const o = (Qn * (s + 1)) / 32;
    const a = s % 7 === 1 || s % 7 === 2 ? e1 : s % 5 ? 5688303 : 2913160;
    for (const [r, l, c, d] of [
      [9.99, 10.64, 4.812, 4.931],
      [10.8, 11.5, 4.96, 5.09],
    ]) {
      Ia(i.tri, a, Pe(n + 0.015, c, r), Pe(o - 0.015, c, r), Pe(o - 0.015, d, l), Pe(n + 0.015, d, l));
    }
    e(ve, Pe(n, 5.18, 12.14), Pe(n, 5.18, 12.69), 0.026);
    e(Ze, Pe(n, 5.18, 12.69), Pe(o, 5.18, 12.69), 0.036);
    e(s % 2 ? Ze : Hn, Pe(n, 2.41, 4.81), Pe(n, 2.41, 6.51), 0.048);
  }
  for (let s = 0; s < 16; s += 1) {
    const n = (Qn * s) / 16;
    t(s % 2 ? ve : Ze, 0.16, Pe(n, 2.49, 0.31), Pe(n, 1.89, 3.64), Pe(n, 2.32, 7.43), Pe(n, 4.83, 9.3));
    e(ve, Pe(n, 4.74, 9.76), Pe(n, 5.12, 11.8), 0.11);
    e(Ze, Pe(n, 4.97, 10.71), Pe(n + Qn / 16, 4.97, 10.71), 0.04);
    if (!(s % 4)) {
      e(Hn, Pe(n, 2.36, 5), Pe(n, 2.36, 7.28), 0.045);
      e(e1, Pe(n, 5, 12.26), Pe(n, 5, 13.12), 0.06);
    }
  }
  e(Ze, [0, 13, 0], [0, 17.6, 0], 0.32, 0.046);
  e(e1, [0, 17.41, 0], [0, 17.8, 0], 0.093);
}

/** Vendor `Ay`: skyTruss. */
function Ay({ box: i, rod: e, path: t }: ColoredGeometryBuilder): void {
  i(Ze, 0, 0.93, 0, 14.3, 0.22, 2.35);
  i(ve, 0, -0.87, 0, 14.3, 0.15, 1.98);
  for (const s of [-1, 1]) {
    i(v1, 0, 1.58, s * 0.83, 14.25, 1.12, 0.12);
    i(Hn, 0, 1.13, s * 0.97, 14.21, 0.062, 0.081);
    i(ve, 0, 2.19, s * 0.91, 14.33, 0.2, 0.22);
    for (let n = 0; n < 10; n += 1) {
      const o = -7.13 + 1.426 * n;
      e(Ze, [o, 1.02, s * 0.94], [o + 1.426, 2.21, s * 0.94], 0.056);
      e(ve, [o, 1.02, s * 0.94], [o, 2.21, s * 0.94], 0.073);
      if (n % 2 === 0) t(Ze, 0.08, [o, -0.92, s * 0.9], [o, -1.26, 0], [o, -0.92, -s * 0.9]);
    }
  }
  i(Ze, 0, 2.27, 0, 14.24, 0.12, 1.98);
}

/** Vendor `Ty`: flowerRail. */
function Ty({ box: i, rod: e }: ColoredGeometryBuilder): void {
  i(ji, 0, 0.22, 0.41, 2.86, 0.18, 1.01);
  for (const t of [0.4, 1.15]) i(ve, 0, t, 0.88, 2.77, 0.064, 0.072);
  for (let t = -6; t <= 6; t += 1) i(ve, t * 0.224, 0.76, 0.88, 0.037, 0.81, 0.04);
  for (const t of [-1, 1]) {
    i(ve, 1.36 * t, 1.14, 0.47, 0.07, 0.073, 0.86);
    e(Ze, [1.2 * t, -0.27, 0.04], [1.2 * t, 0.19, 0.79], 0.064);
    i(12081209, t * 0.69, 0.93, 0.98, 1, 0.32, 0.28);
    for (let s = 0; s < 7; s += 1) {
      const n = t * 0.69 + (s - 3) * 0.135;
      i(s % 2 ? 6526020 : 3305549, n, 1.14 + 0.04 * _i(s * 7), 1, 0.17, 0.2, 0.34);
      if (s % 3) i(s % 2 ? 16737904 : 16766837, n, 1.27, 1.1, 0.094, 0.114, 0.11);
    }
  }
}

/** Vendor `Py`: pavilion. */
function Py({ box: i, rod: e, tri: t }: ColoredGeometryBuilder): void {
  for (let s = -4; s <= 4; s += 1) {
    const n = s % 2 ? ji : v0;
    const o = s * 0.32;
    Ia(t, n, [o - 0.16, 2.63, 1.05], [o + 0.16, 2.63, 1.05], [o + 0.16, 3, 0.04], [o - 0.16, 3, 0.04]);
    i(n, o, 2.53, 1.05, 0.32, 0.21, 0.046);
  }
  for (const s of [-1.33, 1.33]) e(yt, [s, 2, 0.03], [s, 2.66, 1], 0.036);
  i(Ps, 0, 0.28, 0.31, 2.54, 0.47, 0.57);
  i(yt, 0, 0.54, 0.31, 2.68, 0.066, 0.66);
  for (const s of [-1.24, 1.24]) i(Ps, s, 1.14, 0.53, 0.056, 1.21, 0.064);
  for (const s of [0.64, 1.11, 1.59]) {
    i(Ps, 0, s, 0.31, 2.51, 0.071, 0.56);
    i(yt, 0, s, 0.603, 2.49, 0.037, 0.032);
    for (let n = -3; n <= 3; n += 1) {
      const o = 0.18 + 0.06 * Ls(n * 4 + 8 * s);
      const a = n * 0.327;
      e([12075076, 15113024, 4429957, 4685232][(n + 4) % 4], [a, s, 0.32], [a, s + o, 0.32], 0.106, 0.114);
      i(ji, a, s + o + 0.022, 0.32, 0.21, 0.067, 0.22);
      i(ji, a, s + 0.114, 0.428, 0.114, 0.087, 0.014);
    }
  }
}

/** Vendor `Iy`: florist. */
function Iy({ box: i, rod: e, tri: t }: ColoredGeometryBuilder): void {
  for (const s of [-1.31, 1.31]) {
    i(ve, s, 1.48, 0.12, 0.085, 2.74, 0.16);
    e(ve, [s, 1.98, 0.11], [s, 2.61, 0.87], 0.037);
  }
  for (let s = 0; s < 3; s += 1) {
    const n = 2.79 - 0.086 * s;
    i(s === 1 ? ji : 13395268, 0, n, 0.22 + s * 0.305, 2.87, 0.12, 0.34);
  }
  for (let s = 0; s < 2; s += 1) {
    const n = 0.31 + 0.53 * s;
    const o = 0.51 - 0.29 * s;
    i(Ps, 0, n - 0.091, o, 2.63, 0.19, 0.39);
    for (let a = -3; a <= 3; a += 1) {
      const r = a * 0.369;
      const l = [16742025, 16757791, ji, 16533057][(a + s + 5) % 4];
      e(s ? ji : 12148799, [r, n, o], [r, n + 0.261, o], 0.097, 0.142);
      for (let c = 0; c < 6; c += 1) {
        const d = c * 2.4 + a;
        const h = n + 0.43 + 0.087 * Ls(c * 3.4 + a);
        const f: Pos3 = [r + 0.16 * _i(d), h, o + 0.137 * Ls(d)];
        t(c % 2 ? 4097094 : 6525252, new Vector3(r - 0.082, n + 0.24, o), new Vector3(r + 0.084, n + 0.24, o + 0.07), new Vector3(...f));
        if (c % 2) i(l, f[0], f[1], f[2], 0.101, 0.105, 0.133);
      }
    }
  }
}

/** Vendor `Ey`: shade. */
function Ey({ box: i, rod: e, tri: t }: ColoredGeometryBuilder): void {
  for (const s of [-1.28, 1.28]) {
    e(ve, [s, 2.08, 0.07], [s, 2.88, 0.79], 0.05);
    i(Ze, s, 2.96, 0.49, 0.076, 0.17, 0.94);
  }
  for (let s = 0; s < 5; s += 1) i(s % 2 ? Ze : ve, 0, 2.91, 0.23 + s * 0.18, 2.96, 0.073, 0.128);
  Ia(t, v1, [-1.47, 3.03, 0.05], [-1.47, 3.03, 0.98], [1.47, 3.03, 0.98], [1.47, 3.03, 0.05]);
  i(yt, 0, 2.97, 0.967, 2.98, 0.093, 0.057);
}

/** Vendor `Ly`: izakaya. */
function Ly({ box: i, rod: e }: ColoredGeometryBuilder): void {
  i(Ps, 0, 0.31, 0.21, 2.85, 0.51, 0.48);
  i(ve, 0, 0.58, 0.24, 2.93, 0.085, 0.54);
  for (let t = -4; t <= 4; t += 1) {
    const s = t * 0.32;
    i(Ps, s, 1.53, 0.16, 0.041, 1.93, 0.083);
    i(t % 3 === 0 ? i5 : ve, s, 2.19, 0.51, 0.3, 0.59, 0.036);
    i(ji, s, 2.22, 0.534, 0.107, 0.102, 0.017);
    i(yt, s, 1.97, 0.534, 0.28, 0.021, 0.017);
    const n = 0.18 + 0.08 * Ls(t * 1.8);
    e(t % 2 ? v0 : ji, [s, 0.62, 0.33], [s, 0.62 + n, 0.33], 0.082, 0.11);
    e(yt, [s, 0.62 + n, 0.33], [s, 0.76 + n, 0.33], 0.042);
  }
  for (const t of [1.11, 1.83, 2.51]) i(Ps, 0, t, 0.21, 2.93, 0.062, 0.105);
  i(Ps, 0, 2.56, 0.33, 2.98, 0.096, 0.61);
  for (const t of [-1, 1]) {
    const s = 1.18 * t;
    e(ve, [s, 2.6, 0.75], [s, 2.12, 0.75], 0.028);
    for (let n = -3; n <= 3; n += 1) {
      const o = 1.93 + 0.08 * n;
      const a = 0.192 - 0.008 * n * n;
      e(n % 2 ? 13842212 : 16737329, [s, o, 0.75], [s, o + 0.08, 0.75], a);
    }
    for (const n of [1.69, 2.26]) i(ve, s, n, 0.75, 0.24, 0.064, 0.25);
  }
}

/** Vendor `Ry`: arcade. */
function Ry({ box: i, rod: e }: ColoredGeometryBuilder): void {
  for (let t = -1; t <= 1; t += 1) {
    const s = t === 0 ? e1 : Hn;
    const n = 0.84 * t;
    i(ve, n, 1.14, 0.32, 0.79, 2.06, 0.62);
    i(Ze, n, 1.38, 0.63, 0.7, 0.86, 0.085);
    i(1517385, n, 1.42, 0.687, 0.58, 0.66, 0.033);
    i(s, n, 2, 0.654, 0.71, 0.16, 0.05);
    i(Ze, n, 0.94, 0.71, 0.79, 0.13, 0.37);
    for (let o = 0; o < 4; o += 1) i(s, n + 0.1 * o - 0.15, 1.031, 0.79, 0.057, 0.056, 0.06);
    for (const o of [-1, 1]) {
      i(s, n + o * 0.33, 0.53, 0.647, 0.03, 0.64, 0.048);
      e(s, [n + o * 0.18, 1.51, 0.71], [n, 1.3, 0.71], 0.023);
    }
  }
  i(Ze, 0, 2.54, 0.39, 2.87, 0.19, 0.88);
  i(Hn, 0, 2.55, 0.84, 2.62, 0.061, 0.028);
}

/** Vendor `jy`: brackets. */
function jy({ box: i, rod: e }: ColoredGeometryBuilder): void {
  for (const t of [-1, 1]) {
    const s = 1.23 * t;
    i(ve, s, 1.62, 0.17, 0.12, 3.24, 0.27);
    for (let n = 0; n < 3; n += 1) {
      const o = 0.58 + n * 0.92;
      e(Ze, [s, o, 0.21], [s, o + 0.43, 0.68], 0.054);
      i(Ze, s, o + 0.43, 0.46, 0.18, 0.087, 0.6);
      i(Hn, s, o + 0.43, 0.77, 0.131, 0.05, 0.031);
    }
  }
  i(Ze, 0, 0.13, 0.38, 2.99, 0.147, 0.86);
}

/** Vendor `By`: pendant. */
function By(i: ColoredGeometryBuilder): void {
  i.box(ve, 0, 1.76, 0.26, 0.13, 2.13, 0.39);
  i.rod(yt, [0, 2.56, 0.17], [0, 2.56, 1.96], 0.059);
  i.rod(ve, [0, 1.95, 0.14], [0, 2.56, 1.36], 0.049);
  i.rod(ve, [0, 2.56, 1.46], [0, 2.17, 1.46], 0.051);
  i.rod(ve, [-0.1, 1.49, 1.46], [0.1, 1.49, 1.46], 0.73);
  for (const e of [-1, 1]) {
    wf(
      {
        tri: (t, ...s) =>
          i.tri(
            t,
            ...(s.map((n) => n.add(new Vector3(0, 0, 1.46))) as [Vector3, Vector3, Vector3]),
          ),
        rod: (t, s, n, o, a) => i.rod(t, [s[0], s[1], s[2] + 1.46], [n[0], n[1], n[2] + 1.46], o, a),
      },
      (e * Z0) / 2,
      1.49,
      0.103,
      0.73,
    );
  }
}

/** Vendor `n5`: 12 prop geometries. */
export const n5: Record<string, (b: ColoredGeometryBuilder) => void> = {
  belfry: zy,
  pagoda: Sy,
  lookout: Cy,
  skyTruss: Ay,
  flowerRail: Ty,
  pavilion: Py,
  florist: Iy,
  shade: Ey,
  izakaya: Ly,
  arcade: Ry,
  brackets: jy,
  pendant: By,
};

export const PROP_GEOMETRY_NAMES = Object.keys(n5);

const propGeometries = new Map<string, BufferGeometry>();

/** Build (and cache) one of the 12 `n5` prop geometries (`Ta` vertex-colored). */
export function propGeometryOf(name: string): BufferGeometry | undefined {
  const maker = n5[name];
  if (!maker) return undefined;
  let geometry = propGeometries.get(name);
  if (!geometry) {
    geometry = buildColoredGeometry(maker);
    propGeometries.set(name, geometry);
  }
  return geometry;
}

/** Vendor `qy`: one Lambert(vertexColors, DoubleSide) per `n5` prop name. */
export function createPropMaterials(mats: Record<string, Material>): void {
  for (const e of Object.keys(n5)) {
    mats[e] = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  }
}

/**
 * Vendor `Oy` (split@260503 L1216): rooftop prop/landmark attachment. Queries block
 * `facades`/`layers`, adds `n5` prop items, mutates the picked roof part box/h/y and
 * raises `roofRise`.
 */
export function Oy(i: GenApi, e: Block): void {
  const t = i.district === "neon";
  const s = i.district === "sakura";
  const n = ((e.x + 656) / 32) * 13 + ((e.z + 656) / 32) * 19;
  const o = !e.outer || (!!i.tide && !i.large);
  if (!o && n % 4) return;
  const a = !!e.traditional || e.kind === "h";
  for (let f = 0; f < 4; f += 1) {
    const u = f % 2 ? 1 : -1;
    const p = f < 2;
    const m = p ? (u === 1 ? 0 : Math.PI) : (u * Math.PI) / 2;
    const g = (b: string, w: number, x: number): void => {
      const v = e.facades![w][f * 6 + x];
      i.add(b, 16777215, v.x + (p ? 0 : u * 0.22), 0.16 + w * 3.6, v.z + (p ? u * 0.22 : 0), 1, 1, 1, v, m);
    };
    const y = n + f;
    if (!p) {
      if ((!t || !e.back) && y % 4 !== 0) {
        const b = t ? "arcade" : a ? "izakaya" : y % 5 === 2 ? "florist" : s ? "izakaya" : "pavilion";
        g(b, 0, y % 2 ? 1 : 4);
        if (!t && !a) g(b === "florist" ? "pavilion" : "florist", 0, y % 2 ? 2 : 3);
      }
      if (!t && !a && y % 3 === 0 && e.floors >= 2) g("pendant", 1, y % 2 ? 4 : 1);
    }
    if (!(a || !o)) {
      if (t) {
        for (let b = 1; b < e.floors; b += 1) {
          if (!p || e.back) g("brackets", b, y % 2 ? 0 : 5);
        }
      } else if (e.retail || e.style === 1 || e.style === 5) {
        for (let b = 1; b < e.floors; b += 2) {
          for (let w = 1; w <= 4; w += 1) g("shade", b, w);
        }
      } else if (y % 3 !== 0) {
        for (let b = 1; b < e.floors; b += 2) {
          for (const w of [1, 4]) g("flowerRail", b, w);
        }
      }
    }
  }
  // branch-justification: ①a=传统或 kind "h"；o/kinds/D/design12/style2 为 vendor Oy 冻结数据条件
  if (a || !o || e.kind === "D" || (!s && !t && (e.design === 12 || e.style === 2))) return;
  const r = e.layers[e.floors]
    .filter(
      (f) =>
        f.kind === "roof" &&
        f.w >= 3.4 &&
        f.d >= 3 &&
        f.w < 14 &&
        f.d < 14 &&
        (!e.retail || f.w === 5.2) &&
        (!t || f.d > 4),
    )
    .sort((f, u) => u.w * u.d - f.w * f.d)[0];
  if (!r || (n % 13 !== 1 && !(e.x === -16 && e.z === 16) && !(e.x === 16 && e.z === -16))) return;
  const l = t ? "lookout" : s ? "pagoda" : "belfry";
  const c = t ? (r.w > 8 ? 1 : 0.72) : Math.min(1, r.d / 3.9);
  const h =
    t && r.d === 10 ? r.box.min.y + 1.85 * (e.back ? 2 : e.kind === "H" ? 4 : 3) - 0.04 : r.box.max.y - 0.065;
  i.add(l, 16777215, r.x, h, r.z, c, c, c, r);
  r.box.max.y = h + c * (t ? 17.8 : s ? 8.17 : 9.52);
  r.h = r.box.max.y - r.box.min.y;
  r.y = r.box.min.y + r.h / 2;
  e.roofRise = Math.max(e.roofRise ?? Number.NEGATIVE_INFINITY, r.box.max.y - e.floors * 3.6);
}
