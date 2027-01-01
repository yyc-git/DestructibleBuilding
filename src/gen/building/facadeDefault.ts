// branch-justification: ①本文件复刻 vendor C7/v7/A7 的 lintel/design/style 字面量分支，这些是冻结 oracle
//   的 part kind / 风格数据契约，必须字面量才能逐 item 对齐；②改成配置字段会偏离 vendor fixture、无法通过
//   GEN_FULL 对拍。

import type { GenApi } from "./api";
import type { WallPart } from "./api";
import type { StylePaletteRow } from "../data/styles";
import { ROOF_PALETTE_HIGH, STYLE_PALETTE_HIGH, STYLE_PALETTE_LOW } from "../data/styles";
import type { Block } from "../types";

const Uo = 16445913;
const D3 = 2570054;
const b0 = 4295033;
const Rn = 15971665;
const Nt = [-1, 1] as const;

type C7Add = (
  type: string,
  color: number,
  q: number,
  yOff: number,
  zOffset: number,
  w: number,
  h: number,
  d?: number,
) => unknown;

/**
 * Vendor `v7` (split@23437 L65): high-detail default facade. `r` is the C7 item-add
 * helper (`I`), `l` is the wall yaw, `c` is the palette row, `d` the C7 rng draw.
 */
export function v7(
  i: GenApi,
  e: Block,
  t: WallPart,
  s: boolean,
  n: number,
  o: number,
  a: number,
  r: C7Add,
  l: number,
  c: StylePaletteRow,
  d: number,
): void {
  const { x: h, z: f, f: u } = t;
  const [p, m, g, y, b, w] = c;
  const x = u === e.floors - 1;
  const v = o === 0 || o === 5;
  const M = o === 2 || o === 3;
  const C = o < 3 ? -1 : 1;
  const z = (E: number, L: number, B: number, S: number, P: number, N = 3): void => {
    r("trim", E, 0, L, N, B, S, P);
  };
  function k(
    E: number,
    L: number,
    B: number,
    S: number,
    P: number,
    N: number,
    j: number,
    q: number,
  ): void {
    i.add("trim", E, h + (s ? L : n * S), a + B, f + (s ? n * S : L), P, q, Math.hypot(N, j), t, l, Math.atan2(j, N));
  }
  function A(
    E: number,
    L: number,
    B: number,
    S: number,
    P: number,
    N: number,
    j: number,
    q: number,
  ): void {
    i.add("trim", E, h + (s ? L : n * S), a + B, f + (s ? n * S : L), q, Math.hypot(P, N), j, t, s ? Math.PI * 0.5 : 0, Math.atan2(P, N));
  }
  function T(
    E: number,
    L: number,
    B: number,
    S: number = m,
    P: number = b,
    N: boolean = false,
  ): void {
    const j = (3 - E) * 0.5;
    const q = B - L;
    const R = N ? "trim" : p;
    r(R, S, 0, L * 0.5, 3, L, 0.415);
    r(R, S, 0, (B + 3.6) * 0.5, 3, 3.6 - B, 0.415);
    for (const H of [-1, 1]) {
      const O = v && H === C ? 0.08 : 0;
      r(R, S, H * (1.5 - (j - O) * 0.5), L + q * 0.5, j + O, q, 0.42 + O);
    }
    i.add("pane", P, h + (s ? 0 : n * 0.027), a + L + q * 0.5, f + (s ? n * 0.027 : 0), E, q, 1, t, l);
  }
  function I(E: number, L: number, B: number, S: number, P: number): void {
    i.add("arch", E, h + (s ? 0 : n * 0.12), a + L - S * 0.5, f + (s ? n * 0.12 : 0), B, S, P, t, l);
  }
  switch (e.design) {
    case 8: {
      if (x) {
        T(1.43, 0.56, 2.6, w, b, true);
        for (const L of [-1, 1]) {
          k(w, L * 1.115, 1.8, 0.443, 0.77, 0.648, 3.6, 0.12);
          r("trim", g, L * 0.795, 1.49, 0.18, 2.14, 0.66, 0.457);
          A(g, L * 0.46, 2.815, 0.515, -L * 0.94, 0.58, 0.16, 0.76);
        }
        z(g, 2.59, 0.17, 0.76, 0.52, 1.94);
        z(g, 0.49, 0.16, 0.84, 0.434, 1.89);
        z(3497057, 0.16, 0.146, 0.92, 0.41);
        return;
      }
      const E = u === 1 || u === e.floors! - 2;
      T(1.79, E ? 0.17 : 0.53, 2.934);
      z(g, 2.984, 0.167, 0.56, 0.14, 2.21);
      r("trim", 15058844, 0, 2.926, 0.224, 0.36, 0.32, 0.315);
      if (E) {
        z(g, 0.037, 0.236, 1.05, 0.41);
        z(y, 0.99, 0.086, 0.082, 0.876);
        z(y, 0.252, 0.064, 0.068, 0.876);
        for (let L = -3; L <= 3; L += 1) r("trim", y, L * 0.468, 0.564, 0.052, 0.852, 0.052, 0.876);
      } else {
        z(g, 0.493, 0.148, 0.72, 0.135, 2.08);
        z(12821628, 3.497, 0.09, 0.558, 0.056);
      }
      return;
    }
    case 9: {
      const E = Math.min(o, 5 - o);
      const L = 0.49 + 0.312 * (u % 2 ? E : 2 - E);
      T(2.85, 0.135, 3.28, y, o % 2 ? b : 4561347, true);
      z(y, 3.303, 0.125, L, 0.114 + L * 0.5);
      z(g, 3.479, 0.225, L + 0.27, 0.065 + L * 0.5);
      z(w, 0.39, 0.43, 0.146, 0.179);
      r("trim", g, -1.446, 1.735, 0.109, 3.47, 0.402, 0.154);
      if (E === 1 || x) r("trim", 11329516, 0, 1.77, 0.068, 3.15, 0.22, 0.12);
      return;
    }
    case 10: {
      const E = M && n * (s ? e.z! : e.x!) < 0;
      T(2.31, E ? 0.19 : 0.49, 2.99, d < 0.33 ? 15183249 : m);
      if (x) I(13533789, 2.99, 2.31, 0.53, 0.37);
      z(g, E ? 0.162 : 0.43, 0.147, 0.71, 0.117, 2.53);
      z(w, 3.147, 0.204, 0.553, 0.077, 2.73);
      if (o % 2 === 0) r("redbrick", 16371370, -1.314, 1.8, 0.367, 3.6, 0.459, 0.163);
      if (x || u === 1) z(g, 3.464, 0.182, 0.71, 0.158);
      if (E) {
        z(y, 0.059, 0.153, 1.291, 0.709);
        z(y, 1.106, 0.06, 0.066, 1.29);
        for (let L = -2; L <= 2; L += 1) r("trim", y, L * 0.644, 0.601, 0.055, 1.01, 0.05, 1.29);
        if (o === 2 + (u % 2) && !x) {
          const L = u % 2 ? -1 : 1;
          A(y, 0, 1.8, 1.075, 2.68 * L, 3.57, 0.133, 0.087);
          A(y, 0, 1.8, 0.427, 2.68 * L, 3.57, 0.133, 0.087);
          for (let B = -4; B <= 4; B += 1) r("trim", y, B * 0.31 * L, 1.807 + B * 0.413, 0.355, 0.068, 0.726, 0.751);
        }
      }
      return;
    }
    case 11: {
      const E = (o + u + (e.variant ?? 0)) % 3 !== 0;
      const L = [15232849, 3184782, 14852680, 13194822][e.variant ?? 0];
      T(2.565, E ? 0.13 : 0.57, 2.87, E ? g : m);
      z(g, 3.462, 0.235, 0.721, 0.188);
      if (E) {
        if (z(g, 0.044, 0.21, 1.3, 0.633), z(L, 0.434, 0.587, 0.137, 1.206), r("glass", 5943227, 0, 0.922, 2.964, 0.392, 0.064, 1.24), z(g, 1.127, 0.071, 0.107, 1.237), r("trim", g, C * 1.424, 0.641, 0.146, 1.067, 1.132, 0.691), d > 0.51) {
          r("trim", 8668983, -0.525, 0.917, 1.138, 0.325, 0.413, 1.042);
          for (let B = -1; B <= 1; B += 1) r("leaf", B === 0 ? 6722866 : 4423760, -0.525 + 0.355 * B, 1.195, 0.215, B === 0 ? 0.267 : 0.18, 0.202, 1.05);
        }
      } else {
        z(g, 0.519, 0.154, 0.748, 0.173, 2.775);
        k(L, 0, 2.879, 0.702, 2.77, 1.083, 0.395, 0.089);
        z(L, 2.599, 0.189, 0.082, 1.232, 2.768);
        for (const B of [-1, 1]) k(g, B * 0.84, 2.912, 0.717, 0.182, 1.05, 0.385, 0.053);
      }
      return;
    }
    case 12: {
      const E = x ? (M ? 1.09 : 0.876) : 0.576;
      T(2.06, 0.32, 3.6 - E, m);
      for (const L of [-1, 1]) {
        r("trim", g, 1.295 * L, 1.8, 0.412, 3.6, 0.525, 0.21);
        r("trim", g, 1.156 * L, 1.8, 0.232, 3.6, 0.222, 0.437);
      }
      if (r("trim", y, 0, 1.82, 0.095, 3.3, 0.207, 0.135), z(w, 0.254, 0.103, 0.23, 0.247, 2.15), M && r("trim", w, -C * 1.156, 1.8, 0.082, 3.6, 0.097, 0.571), M || x) {
        for (let L = -1; L <= 1; L += 1) {
          const B = E * (L === 0 ? 0.966 : 0.63);
          r("trim", w, L * 0.38, 3.599 - E + B * 0.5, 0.152, B, 0.14, 0.272);
        }
      } else z(y, 3.279, 0.228, 0.118, 0.252, 1.72);
      return;
    }
    case 13: {
      if (T(2.862, 0.119, 3.297, y, M ? 2121617 : b, true), z(2376037, 3.469, 0.234, 0.536, 0.106), z(w, 3.349, 0.083, 0.139, 0.312), r("trim", M ? w : g, -1.423, 1.8, 0.136, 3.6, M ? 0.311 : 0.62, o === 0 ? 0.34 : 0.237), M) r("trim", 8631239, 0, 1.689, 0.065, 3.242, 0.219, 0.183);
      else {
        const E = (o + u) % 2 ? 1 : -1;
        A(g, 0, 1.8, 0.466, E * 2.9, 3.6, 0.213, 0.258);
        if (o === 5) r("trim", g, 1.41, 1.8, 0.162, 3.6, 0.608, 0.353);
      }
      return;
    }
    case 14: {
      const E = M || x;
      const L = E ? 2.36 : 1.625;
      T(L, 0.461, 3.128, d > 0.81 ? 15043159 : m);
      I(g, 3.128, L, E ? 0.991 : 0.736, 0.464);
      r("trim", y, 0, 3.106, 0.227, 0.325, 0.19, 0.345);
      z(g, 0.408, 0.152, 0.789, 0.191, L + 0.3);
      for (const B of [-1, 1]) {
        if (E) r("trim", g, B * 1.336, 1.318, 0.28, 1.864, 0.491, 0.085);
        else r("trim", w, B * 1.092, 1.413, 0.426, 1.793, 0.128, 0.265);
      }
      if (x || u === 1) k(y, 0, 3.365, 0.472, 3, 0.681, 0.305, 0.163);
      return;
    }
    case 15: {
      const E = (o + u + (e.variant ?? 0)) % 3 !== 0;
      T(2.564, 0.706, 2.824, m);
      z(y, 2.887, 0.155, 0.369, 0.192);
      z(w, 0.673, 0.136, 0.42, 0.205);
      r("trim", y, -1.344, 1.8, 0.225, 3.6, 0.452, 0.184);
      if (E) {
        for (let L = 0; L < 4; L += 1) r("trim", L === 0 ? y : w, C * (0.513 + L * 0.223), 1.789, 0.108, 2.077, 0.198, 0.212);
      } else r("trim", y, 0, 1.762, 0.079, 2.083, 0.239, 0.126);
      if (u % 2 || x) {
        k(3163472, 0, 3.442, 0.58, 3, 1.056, 0.333, 0.121);
        z(y, 3.176, 0.153, 0.162, 1.067);
      }
      return;
    }
    default:
      return;
  }
}

/**
 * Vendor `C7` (split@29239 L71): default facade generator for bay/neon/traditional
 * base style family. `s` horizontal, `n` side, `o` segment 0..5, `a` slab top,
 * `r` is the city rng draw (vendor `B=r()`).
 */
export function C7(
  i: GenApi,
  e: Block,
  t: WallPart,
  s: boolean,
  n: number,
  o: number,
  a: number,
  r: () => number,
): void {
  const l = e.style ?? 0;
  const c = t.f;
  const d = !c;
  const h = c === e.floors - 1;
  const f = (e.design ?? 0) >= 8 ? STYLE_PALETTE_HIGH[l] : STYLE_PALETTE_LOW[l];
  const [u, p, m, g, y, b] = f;
  const { x: w, z: x } = t;
  const v = l === 0 || l === 6 || l === 7;
  const M = l === 1 || l === 5;
  const C = l === 2;
  const z = l === 4;
  const k = o === 0 || o === 5;
  const A = o === 2 || o === 3;
  const T = e.variant === 3 && l === 0 ? 16768958 : p;
  function I(K: string, U: number, Q: number, Y: number, _: number, G: number, J: number, ee = 0): void {
    i.add(K, U, w + (s ? Q : n * ee), a + Y, x + (s ? n * ee : Q), s ? _ : J, G, s ? J : _, t);
  }
  const E = (K: number, U: number, Q: number, Y = 0.58, _ = 0.055, G = 3): void => {
    I("trim", K, 0, U, G, Q, Y, _);
  };
  const L = s ? (n === 1 ? 0 : Math.PI) : (Math.PI * n) / 2;
  if (t.kind === "lintel") {
    I("stone", 16774885, 0, 3.126, 3, 0.946, 0.435);
    E(g, 2.7, 0.088, 0.53);
    return;
  }
  const B = r();
  if ((e.design ?? 0) >= 8 && !d) {
    v7(i, e, t, s, n, o, a, I, L, f, B);
    return;
  }
  const S = d ? 0.215 : M ? 0.098 : C ? 0.195 : z ? 0.225 : v ? (k ? 0.514 : 0.412) : 0.226;
  const P = 3 - S * 2;
  const N = !d && ((l === 3 && (o + c + (e.variant ?? 0)) % 3 !== 0) || (l === 7 && A) || (l === 0 && !k && c === 1) || (l === 6 && A && s));
  const j = d ? 0.28 : M ? 0.12 : N ? 0.082 : C ? 0.478 : z ? 0.36 : 0.635;
  const q = d ? 2.88 : M ? 3.16 : l === 3 ? 2.85 : 3.064;
  const R = q - j;
  const H = !d && ((C && (h || c === 1)) || (v && (h || l === 6) && !N));
  const O = d ? "concrete" : u;
  const D = M && !d ? g : T;
  I(O, d ? m : D, 0, (q + 3.6) / 2, 3, 3.6 - q, 0.422);
  I(O, d ? m : D, 0, j * 0.5, 3, j, 0.415);
  for (const K of [-1, 1]) {
    const U = k && K === (o === 0 ? -1 : 1) ? 0.081 : 0;
    I(O, d ? m : M ? 9214877 : T, K * (1.5 - S * 0.5 + U * 0.5), j + R * 0.5, S + U, R, 0.42 + U, 0);
  }
  const V = B < 0.15 ? 6326422 : y;
  i.add("pane", V, w + (s ? 0 : n * 0.027), a + j + R * 0.5, x + (s ? n * 0.027 : 0), P, R, 1, t, L);
  if (d) {
    E(g, 3.38, 0.14, 0.53);
    E(m, 3.545, 0.14, 0.648);
    I("trim", g, 0, 2.47, P, 0.067, 0.13, 0.1);
    I("trim", g, 0, 1.56, 0.073, 2.6, 0.13, 0.1);
    return;
  }
  if (H) i.add("arch", m, w + (s ? 0 : n * 0.11), a + q - 0.338, x + (s ? n * 0.11 : 0), P, 0.68, 0.35, t, L);
  if (M) {
    const K = l === 1 ? o % 2 === 0 : A || k;
    E(l === 1 ? 3503225 : 4280682, 3.292, 0.225, 0.452);
    E(m, 3.54, 0.116, 0.57);
    I("trim", K ? m : g, -1.407, 1.8, K ? 0.172 : 0.119, 3.6, K ? 0.72 : 0.51, 0.147);
    I("trim", g, 0, 1.64, 0.055, 3.035, 0.137, 0.091);
    if ((k && l === 1) || (l === 5 && A)) I("trim", b, 1.36, 1.8, 0.127, 3.6, 0.53, 0.167);
  } else {
    const K = h || c === 1 || l === 3;
    if (K && E(l === 3 ? m : C ? 7420717 : m, 3.49, 0.213, 0.71, 0.085), l !== 3 && K && E(C ? m : b, 3.33, 0.079, 0.54, 0.062), !N) I("trim", C ? 14731431 : m, 0, j - 0.02, P + 0.25, 0.143, 0.67, 0.123);
    if (H) I("trim", v ? 16307625 : 12552802, 0, q - 0.003, 0.226, 0.344, 0.256, 0.231);
    if (z || l === 7) {
      I("trim", m, -1.423, 1.8, 0.277, 3.6, 0.61, 0.168);
      if (A || k) I("trim", b, -1.42, 1.8, 0.082, 3.6, 0.12, 0.516);
    }
    if (l === 6 && !N) {
      for (const U of [-1, 1]) I("trim", b, U * (P * 0.5 + 0.205), 1.59, 0.328, 1.84, 0.115, 0.253);
    }
    if (C && c % 2 === 0) I("trim", 6698538, -1.453, 1.8, 0.262, 3.6, 0.555, 0.115);
  }
  if (N) {
    const K = l === 3 ? 1.27 : 0.872;
    const U = 0.14 + K;
    const Q = l === 3 ? 5464937 : g;
    I("trim", m, 0, 0.01, 3, 0.192, K + 0.24, 0.5 * K);
    I("trim", Q, 0, 1.11, 2.98, 0.074, 0.09, U);
    if (l === 3) {
      I("trim", e.variant === 1 ? 15249017 : 15263449, 0, 0.399, 2.98, 0.692, 0.128, U);
      I("glass", 4950678, 0, 0.901, 2.94, 0.314, 0.057, U);
    } else {
      I("trim", Q, 0, 0.285, 2.98, 0.06, 0.076, U);
      for (let Y = -2; Y <= 2; Y += 1) I("trim", Q, Y * 0.451, 0.658, 0.039, 0.828, 0.039, U);
    }
    for (const Y of [-1, 1]) {
      I("trim", Q, Y * 1.438, 0.576, 0.059, 1.096, 0.06, U);
      I("trim", Q, Y * 1.438, 1.11, 0.077, 0.069, K, U - K * 0.5);
    }
    if (B > 0.52) {
      I("trim", b, 0.742, 0.316, 1.2, 0.382, 0.35, U - 0.21);
      for (let Y = 0; Y < 3; Y += 1) {
        I("leaf", Y === 0 ? 6456896 : Y === 1 ? 7970374 : 4485713, 0.35 + 0.39 * Y, 0.617, 0.259, 0.237 + Y * 0.065, 0.265, U - 0.217);
      }
    }
  }
}

/**
 * Vendor `A7` (split@31983 L78): high-detail trim decorations on default roof side
 * parts (called from I7 for design >= 8). `t` is the roof part, `s` width axis,
 * `n` side sign, `o` roof center y, `a` the I7 `H` add wrapper.
 */
export function A7(
  i: GenApi,
  design: number,
  t: WallPart,
  s: boolean,
  n: number,
  o: number,
  a: (type: string, color: number, v: number, k: number, u: number, q?: number) => void,
): void {
  const [, r, l, c] = ROOF_PALETTE_HIGH[design];
  const d = (h: number, f: number, u: number, p: number, m: number, g = 0, y = 0.58): void => {
    i.add("trim", h, t.x + (s ? f : g * n), o + y + u * 0.5, t.z + (s ? g * n : f), s ? p : m, u, s ? m : p, t);
  };
  switch (design) {
    case 8:
      a("trim", b0, 0.636, 0.132, 0.61, 0.115);
      a("trim", c, 0.293, 0.082, 0.63, 0.277);
      for (const h of [-6, -3, 0, 3, 6]) d(r, h, 0.34, 0.37, 0.43, 0.311, -0.122);
      break;
    case 9:
      a("trim", l, 0.466, 0.16, 0.47, 0.159);
      a("trim", r, 0.633, 0.129, 0.95, 0.372);
      break;
    case 10:
      a("trim", c, 0.632, 0.126, 0.527, 0.134);
      d(l, 0, 0.333, 7.19, 0.265, 0.084);
      d(c, 0, 0.132, 7.54, 0.41, 0.105, 0.906);
      for (const h of [-7.44, -3.34, 3.34, 7.44]) d(c, h, 1.06, 0.214, 0.353, 0.15, 0);
      break;
    case 11:
      a("trim", l, 0.523, 0.187, 0.523, 0.191);
      a("trim", r, 0.667, 0.128, 0.818, 0.278);
      break;
    case 12:
      a("trim", Rn, 0.315, 0.1, 0.18, 0.463);
      for (const h of Nt) {
        d(l, h * 7.456, 0.604, 2.48, 0.39, 0.111);
        d(r, h * 7.456, 0.809, 1.616, 0.51, 0.15);
        d(Rn, h * 7.456, 1.436, 0.486, 0.174, 0.447, 0.02);
      }
      break;
    case 13:
      a("trim", c, 0.417, 0.211, 0.425, 0.104);
      for (const h of [-7.5, 0, 7.5]) d(r, h, 1.054, 0.377, 0.516, 0.14, 0.02);
      break;
    case 14:
      a("trim", l, 0.654, 0.171, 0.578, 0.12);
      for (const h of [-6, 0, 6]) d(r, h, 0.394, 0.65, 0.467, 0.131);
      break;
    case 15:
      a("trim", l, 0.364, 0.196, 0.327, 0.082);
      a("trim", c, 0.638, 0.166, 0.945, 0.344);
      break;
    default:
      break;
  }
}
