/**
 * Vendor neon geometry + material registry (`Gf=jg`, `kg`, `dg`, `Lg`, `Rg`).
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split L1053-1054 tg (break crease offsets, unused here) / L1059-1062 `pf` atlas material,
 *   L1063-1066 `Y3`/`oi`/`Wn`, L1067-1078 wyvern color consts, L1079 `lg` wyvern geometry,
 *   L1080-1082 `hg`/`dg` wyvern materials, L1083 `fg`, L1084-1106 `nv*` prop builders,
 *   L1107 `kg` nv* materials + geometry map `h0`, L1108-1118 neon constants + Ag/Tg/Pg/Ig,
 *   L1124 `Lg` neon base materials, L1125 `Rg` neon atlas materials (3 webp),
 *   L1126 `jg` type -> geometry resolution.
 *
 * License note: geometry recipes/constants from the original bundle for internal alignment
 * verification (D4); derived in part from three.js (MIT License, Copyright 2010-2024 Three.js
 * Authors). Replace before public release.
 */
// branch-justification: ①类型/look 字面量（ncRing/ncAd/ncPrint/ncTall/nv*/wyvern）是 vendor
//   `jg`/`kg`/`dg`/`Rg` 的冻结几何与材质映射键；②配置化会脱离 split oracle 与 GEOM_NEON 对拍。
import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Material,
} from "three";
import type { AssetTextures } from "../render/loader";
import { atlasMaterial } from "../render/materials";
import type { Item } from "../types";
import { attachAtlasRect, buildColoredGeometry, type ColoredGeometryBuilder } from "./base";

const he = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
const xn = (a: Vector3, b: Vector3, t: number): Vector3 => a.clone().lerp(b, t);

// --- wyvern color consts (split L1069-1078) ---
const vt = 1445420;
const nt = 4728659;
const ai = 7361668;
const Rh = 12486847;
const rs = 15635291;
const Dt = 5504511;
const Bt = 1478306;
const ea = 16724600;
const Dr = 15073279;
const rg = new Set([Dt, ea, Dr]);

interface ColoredArrays {
  position: number[];
  color: number[];
}

/**
 * Vendor `lg()`: procedural wyvern + wing vertex-colored geometry.
 * Returns `{ wyvern, wyvernWing }` (non-indexed BufferGeometry with position/color).
 */
function buildWyvernGeometry(): { wyvern: BufferGeometry; wyvernWing: BufferGeometry } {
  const i: ColoredArrays = { position: [], color: [] };
  const e: ColoredArrays = { position: [], color: [] };
  const t = he(-0.41, 0.72, 0.55).normalize();
  const s = new Color();
  const n = he(0, 1, 0);
  const o = he(0, 0, 1);
  function a(z: ColoredArrays, k: Vector3, A: number, T: number): void {
    z.position.push(k.x, k.y, k.z);
    s.setHex(A);
    z.color.push(s.r * T, s.g * T, s.b * T);
  }
  function r(z: Vector3, k: Vector3, A: Vector3, T: number): void {
    const I = he(0, 0, 0).subVectors(k, z).cross(he(0, 0, 0).subVectors(A, z)).normalize();
    const E = rg.has(T) ? 1.95 : 0.57 + Math.abs(I.dot(t)) * 0.82;
    for (const L of [z, k, A]) a(i, L, T, E);
  }
  function l(z: Vector3, k: Vector3[], A: number[]): void {
    for (let T = 0; T < k.length; T += 1) r(z, k[T], k[(T + 1) % k.length], A[T % A.length]);
  }
  function c(z: Vector3, k: Vector3, A: number, T: number, I: number, E = 5, L = 1): void {
    const B = k.clone().sub(z).normalize();
    const S = he(0, 0, 0).crossVectors(Math.abs(B.y) > 0.96 ? o : n, B).normalize();
    const P = he(0, 0, 0).crossVectors(B, S);
    const N = (R: number): [Vector3, Vector3] => {
      const H = ((R + 0.5) * 2 * Math.PI) / E;
      const O = S.clone()
        .multiplyScalar(Math.cos(H))
        .addScaledVector(P, L * Math.sin(H));
      return [z.clone().addScaledVector(O, A), k.clone().addScaledVector(O, T)];
    };
    let [j, q] = N(0);
    for (let R = 1; R <= E; R += 1) {
      const [H, O] = N(R);
      r(j, H, q, I);
      if (T) r(q, H, O, I);
      j = H;
      q = O;
    }
  }
  function d(z: Vector3[], k: number, A: number): void {
    for (let T = 1; T < z.length; T += 1) c(z[T - 1], z[T], k, k, A, 4);
  }
  function h(z: Vector3, k: Vector3, A: number, T: number, I: number, E: number): void {
    c(xn(z, k, A), xn(z, k, A + T), I, I, E, 7);
  }
  function f(z: Vector3, k: number): void {
    const A: Vector3[] = [];
    for (let T = 0; T < 7; T += 1) A.push(he(z.x + k * Math.cos(T * 0.898), z.y + k * Math.sin(T * 0.898), z.z));
    l(z.clone().addScaledVector(o, -k), A, [vt, nt]);
    l(z.clone().addScaledVector(o, k), A, [ai, nt, vt]);
    c(z.clone().addScaledVector(o, k * 0.55), z.clone().addScaledVector(o, k * 1.14), k * 0.49, 0, Dt, 6);
  }
  function u(z: [((x: number, y: number, z: number) => Vector3), number, number][], k: number[]): void {
    let A: Vector3[] | null = null;
    for (const [T, I, E] of z) {
      const L = Array.from({ length: 8 }, (_B, S) => {
        const P = (S * Math.PI) / 4;
        return T(I * Math.sin(P), E * Math.cos(P), 0);
      });
      if (A) {
        for (let B = 0; B < 8; B += 1) {
          const S = (B + 1) % 8;
          const P = k[B % k.length];
          r(A[B], A[S], L[S], P);
          r(A[B], L[S], L[B], P);
        }
      }
      A = L;
    }
  }
  const p = (z: number, k: number, A: number) => (T: number, I: number, E: number): Vector3 => he(T + z, I + k, E + A);
  u(
    [
      [p(-0.94, -0.81, -2.35), 0.35, 0.37],
      [p(-0.8, -0.55, -1.75), 0.86, 0.81],
      [p(-0.48, -0.23, -0.84), 0.89, 0.88],
      [p(-0.15, 0.1, 0.11), 1.23, 1.19],
      [p(0.14, 0.12, 0.82), 1.02, 1.12],
      [p(0.4, 0.33, 1.35), 0.52, 0.62],
    ],
    [ai, nt, vt, nt, vt, nt, vt, ai],
  );
  for (const z of [-1, 1]) {
    for (let I = 0; I < 4; I += 1) {
      const E = p(-0.12 * I, -0.04 - I * 0.14, 0.99 - I * 0.66);
      const L = 1.19 - I * 0.098;
      const B = [E(z * L, 0.43, 0), E(z * (L + 0.07), 0.11, -0.35), E(z * L, -0.47, 0.04), E(0.14, -1.09, 0.23), E(z * 0.77, -0.16, 0.37)];
      l(E(z * L, -0.16, 0.36), B, [Rh, nt, ai, Bt, vt]);
      d([B[1], B[2], B[3]], 0.043, I % 2 ? rs : Dt);
    }
    const k = he(0.08, -0.91, 1.04);
    const A = he(0.12 + z * 0.83, -0.34, 1.19);
    const T = he(0.28, 0.33, 1.31);
    l(he(0.21 + z * 0.37, -0.26, 1.5), [k, A, T], [ai, rs, Bt]);
    d([k, A, T], 0.054, Dt);
  }
  l(
    he(0.2, -0.27, 1.72),
    [he(0.23, 0.13, 1.5), he(0.5, -0.22, 1.55), he(0.18, -0.73, 1.39), he(-0.1, -0.22, 1.55)],
    [Dr, Dt, Bt, Dt],
  );
  const m = new CatmullRomCurve3([
    he(-0.86, -0.59, -1.88),
    he(-2, -1.83, -3.03),
    he(-3.59, -2.37, -3.54),
    he(-4.94, -2.61, -2.69),
    he(-5.74, -3.5, -1.55),
    he(-6.67, -3.6, -0.39),
    he(-7.05, -3.04, 0.46),
  ]);
  for (let z = 0; z < 18; z += 1) {
    const k = m.getPointAt(z / 18);
    const A = m.getPointAt((z + 1) / 18);
    const T = 0.56 - z * 0.027;
    c(k, A, T, T * 0.94, vt, 7);
    c(k, xn(k, A, 0.84), T * 1.13, T, z % 2 ? nt : ai, 7);
    h(k, A, 0.82, 0.13, T * 1.045, z % 3 ? rs : ea);
    if (z < 12 && z % 2 === 0) c(k, k.clone().add(he(-T * 0.64, T * 1.98, -T)), T * 0.4, 0, Bt);
  }
  l(
    he(-7.11, -2.71, 0.67),
    [he(-6.66, -3.47, 0.24), he(-7.05, -2.98, 0.6), he(-6.75, -1.97, 0.94), he(-7.39, -2.65, 0.55), he(-7.16, -3.17, 0.36)],
    [nt, Dt, rs, ai, ea],
  );
  const g = [he(0.07, 0.42, 0.65), he(0.38, 0.89, 1.32), he(0.83, 1.26, 1.9), he(1.31, 1.32, 2.55), he(1.71, 1.07, 3.17)];
  for (let z = 0; z < 4; z += 1) {
    const k = g[z];
    const A = g[z + 1];
    const T = 0.75 - 0.065 * z;
    c(k, A, T, T - 0.04, vt, 8);
    c(k, xn(k, A, 0.79), T * 1.17, T, ai, 8);
    h(k, A, 0.75, 0.13, T * 1.03, z % 2 ? Dt : Bt);
    c(k.clone().add(he(0, T * 0.54, 0)), k.clone().add(he(-0.5, 1.52, -0.8)), 0.31, 0, nt);
  }
  const y = (25 * Math.PI) / 180;
  const b = 0.42;
  const w = Math.cos(y);
  const x = Math.sin(y);
  const v = (z: number, k: number, A: number): Vector3 => {
    const T = A * Math.cos(b) + k * Math.sin(b);
    return he(1.64 + w * z + x * T, 1.09 + k * Math.cos(b) - A * Math.sin(b), 3.16 + w * T - x * z);
  };
  const M = (z: number, k: number, A: number, T: number): [((I: number, E: number) => Vector3), number, number] => [
    (I, E) => v(I, z + E, k),
    A,
    T,
  ];
  u(
    [M(0, -0.53, 0.53, 0.59), M(0.13, 0.02, 1.04, 0.87), M(0.02, 0.72, 0.78, 0.61), M(-0.11, 1.47, 0.41, 0.31), M(-0.18, 1.79, 0.23, 0.16)],
    [Bt, vt, nt, vt, vt, nt, vt, Bt],
  );
  l(
    v(0, -0.16, 1.9),
    [v(-0.39, -0.24, 1.43), v(0, 0.25, 1.32), v(0.39, -0.24, 1.43), v(0, -0.39, 1.49)],
    [Bt, ai, vt, nt],
  );
  c(v(0, -0.32, 0.09), v(0, -0.53, 1.62), 0.65, 0.25, nt, 7, 0.46);
  d([v(0, 1, -0.26), v(0, 0.75, 0.59), v(0, 0.39, 1.27), v(0, 0.1, 1.71)], 0.081, Dt);
  for (const z of [-1, 1]) {
    const k = (q: number, R: number, H: number): Vector3 => v(q * z, R, H);
    const A = k(0.64, 0.45, -0.03);
    const T = k(1.08, 1.31, -1.06);
    const I = k(1.35, 2.7, -2.44);
    c(A, T, 0.37, 0.23, ai, 7);
    c(T, I, 0.23, 0, Bt, 6);
    h(A, T, 0.38, 0.16, 0.36, rs);
    h(A, T, 0.81, 0.11, 0.28, ea);
    d([k(0.76, 0.43, 0.19), k(1.19, 1.28, -0.93), I], 0.054, Dt);
    c(k(0.88, 0.24, -0.08), k(1.96, 1.36, -1.81), 0.26, 0, rs, 5);
    c(k(0.87, 0.13, 0.16), k(2.04, 0.59, -1.17), 0.33, 0, nt, 5);
    const E = [k(0.21, 0.4, 1.02), k(0.77, 0.87, 0.37), k(1.45, 1.16, -0.51), k(1.07, 0.39, 0.35), k(0.69, 0.25, 0.9)];
    l(k(0.88, 0.68, 0.65), E, [Bt, ai, nt, vt, Bt]);
    d([E[0], E[1], E[2]], 0.046, Dt);
    const L = [k(0.4, 0.12, 1.13), k(0.72, 0.37, 0.91), k(1.13, 0.51, 0.39), k(0.86, 0.04, 0.76)];
    l(k(0.73, 0.2, 1.09), L, [Dr, Dt, Bt, Dt]);
    l(
      k(1.05, -0.17, 0.62),
      [k(0.52, -0.12, 1.04), k(0.92, 0.04, 0.75), k(1.54, 0.06, -0.43), k(1.23, -0.86, -0.32), k(0.64, -0.54, 0.48)],
      [vt, Bt, nt, Rh, ai],
    );
    c(k(0.9, -0.24, 0.11), k(1.49, -1.04, -0.93), 0.26, 0, Bt);
    d([k(1.46, -0.14, -0.45), k(0.98, -0.21, 0.77), k(0.53, -0.23, 1.34)], 0.041, Dt);
    d([k(0.77, -0.43, 0.64), k(0.39, -0.39, 1.52), k(0.18, -0.36, 1.86)], 0.039, ea);
    for (let q = 0; q < 3; q += 1) {
      const R = k(0.61 - q * 0.1, -0.34, 0.93 + q * 0.26);
      c(R, R.clone().add(he(-z * 0.052, -0.37 + q * 0.067, 0.05)), 0.089, 0, Dr, 4);
    }
    const B = he(-0.65 + z * 0.54, -0.66, -1.39);
    const S = he(-0.62 + z * 1.18, -1.63, -0.51);
    const P = he(-0.51 + z * 1.47, -2.53, -1.16);
    const N = he(-0.42 + z * 1.72, -3.24, 0.12);
    const j = he(0.09, z > 0 ? 0.45 : 0, z > 0 ? 0.66 : 0);
    for (const q of [S, P, N]) q.add(j);
    c(B, S, 0.6, 0.4, nt, 7);
    c(S, P, 0.4, 0.275, vt, 7);
    f(S, 0.43);
    c(P, N, 0.31, 0.21, ai, 6);
    h(P, N, 0.24, 0.15, 0.318, rs);
    h(P, N, 0.7, 0.09, 0.258, Dt);
    f(N, 0.29);
    c(P, P.clone().add(he(z * 0.45, -0.64, -0.68)), 0.16, 0, Bt);
    for (const q of [-1, 0, 1]) {
      const R = N.clone().add(he(q * 0.23, -0.23, 0.27));
      const H = R.clone().add(he(q * 0.13, -0.33, 0.33));
      c(N, R, 0.17, 0.142, nt);
      c(R, H, 0.142, 0.092, rs);
      c(H, H.clone().add(he(0, -0.36, -0.11)), 0.103, 0, Dr);
    }
  }
  for (const z of [-1, 1]) {
    const k = (S: number, P: number, N: number): Vector3 => he(z * S, P - z * 0.085 * S, N - z * 0.22 * S);
    const A = k(0.79, 0.45, 0.12);
    const T = k(2.15, 1.41, -0.64);
    const I = k(3.37, 3.45, 0.64);
    const E = [k(8.05, 1.05, -1.97), k(6.28, 0.91, -2.41), k(4.58, 0.03, -2.76), k(2.91, -0.91, -2.1), k(1.22, -0.89, -1.65), T];
    const L = [k(6.47, 4.47, 0.1), k(5.38, 2.96, -0.48), k(4.14, 2.02, -0.88), k(3, 1.46, -0.53), k(1.79, 1.08, -0.25), xn(I, T, 0.5)];
    const B = (S: number, P: number): Vector3 => xn(xn(I, L[S], P), xn(L[S], E[S], P), P);
    for (let S = 0; S < E.length - 1; S += 1) {
      const P = (j: number, q: number): [Vector3, number, number] => {
        const R = xn(B(S, j), B(S + 1, j), q);
        R.y += Math.sin(q * Math.PI) * (0.27 + (0.23 * S) / 5) * j ** 3;
        R.z += 0.19 * Math.sin(j * Math.PI) * Math.sin(q * Math.PI);
        return [R, j, q];
      };
      const N = (...j: [Vector3, number, number][]): void => {
        for (const [q, R, H] of j) {
          const O = Math.sin(R * Math.PI) * Math.sin(H * Math.PI);
          const D = R === 1 ? ea : R === 0 ? 16769929 : O > 0.62 ? 16758330 : O > 0.22 ? 16741928 : 14423901;
          a(e, q, D, 1.35 + O * 0.32);
        }
      };
      for (let j = 0; j < 6; j += 1) {
        for (let q = 0; q < 4; q += 1) {
          const R = P(j / 6, q / 4);
          const H = P((j + 1) / 6, q / 4);
          const O = P((j + 1) / 6, (q + 1) / 4);
          const D = P(j / 6, (q + 1) / 4);
          N(R, H, O);
          if (j) N(R, O, D);
          if (j === 5) c(H[0], O[0], 0.034, 0.034, nt, 4);
        }
      }
    }
    for (let S = 0; S < E.length; S += 1) {
      const P = S === 0 ? 0.17 : 0.076;
      for (let N = 0; N < 6; N += 1) {
        const j = B(S, N / 6);
        const q = B(S, (N + 1) / 6);
        c(j, q, P * (1 - N * 0.13), P * (0.87 - N * 0.13), S ? nt : vt, 5);
        if (!S) {
          c(
            j.clone().add(he(0, P * 0.85, 0)),
            q.clone().add(he(0, P * 0.8, 0)),
            0.038,
            0.032,
            N === 3 ? ea : rs,
            4,
          );
        }
      }
    }
    for (const [S, P] of [
      [A, T],
      [T, I],
    ]) {
      c(S, P, 0.35, 0.21, vt, 7);
      h(S, P, 0.15, 0.46, 0.327, ai);
      h(S, P, 0.22, 0.084, 0.34, rs);
      d([S.clone().add(he(0, 0, 0.28)), P.clone().add(he(0, 0, 0.21))], 0.051, Dt);
    }
    f(A, 0.51);
    f(T, 0.38);
    f(I, 0.31);
    c(I, k(3.86, 4.36, 0.09), 0.22, 0, rs, 6);
    c(I, k(3.04, 4.1, 0.96), 0.17, 0, Bt, 6);
  }
  function C(z: ColoredArrays): BufferGeometry {
    const k = new BufferGeometry();
    for (const A of ["position", "color"]) {
      k.setAttribute(A, new Float32BufferAttribute(z[A as keyof ColoredArrays], 3));
    }
    k.computeBoundingSphere();
    return k;
  }
  return { wyvern: C(i), wyvernWing: C(e) };
}

// --- nv* geometry constants (split L1084-1106) ---
const Js = Vector3;
const jo = Math.PI;
const $i = 1317424;
const ns = 3885155;
const ln = 9414332;
const y2 = 13142585;
const jh = 16379098;
const ug = 2747647;
const mf = 16724872;
const i4 = 16755765;
const b1 = [ug, mf, i4, 8951039, 5504970, 14043903];

/** Vendor `ta(i)` (split L1099): palm/leaf spiral point. */
const ta = (i: number): [number, number, number] => [0.93 * i * i, 6.33 * i, 0.36 * Math.sin(jo * i)];

function mg({ rod }: ColoredGeometryBuilder): void {
  for (let e = 0; e < 11; e += 1) {
    const t = e / 11;
    const s = (e + 1) / 11;
    const n = 0.157 + 0.086 * (1 - t) ** 3;
    rod(e % 2 ? 9725000 : 11831129, ta(t), ta(s), n * 0.85, n);
    rod(6308409, ta(s - 0.013), ta(s), n * 1.035);
  }
  rod(8414003, ta(0.916), ta(1), 0.15, 0.38);
}

function gg({ tri }: ColoredGeometryBuilder): void {
  const e = new Js(...ta(1));
  for (let t = 0; t < 13; t += 1) {
    const s = t * 2.39996;
    const n = t / 12;
    const o = new Js(Math.cos(s), 0, Math.sin(s));
    const a = new Js(-o.z, 0, o.x);
    const r = 1.44 + 1.46 * Math.sin(n * 2.73) + 0.18 * Math.cos(t * 3.7);
    const l = 4.35 - 2.9 * n;
    const c = 2.13 + 1.43 * n;
    const d = 0.32 * Math.sin(7.7 * t);
    const h = (p: number): Vector3 =>
      e
        .clone()
        .addScaledVector(o, r * p)
        .addScaledVector(a, d * Math.sin(jo * p))
        .addScaledVector(Vl, p * (l - c * p));
    const f = t < 4 ? [8961885, 6928755, 10798952] : t < 10 ? [4294755, 2922617, 5749110] : [3500133, 2584928, 5341520];
    const u = 18;
    for (let p = 0; p < u; p += 1) {
      const m = p / u;
      const g = h(m);
      const y = h(m + 1 / u);
      const b = g.clone().addScaledVector(a, -0.036 * (1 - m));
      const w = g.clone().addScaledVector(a, 0.036 * (1 - m));
      const x = y.clone().addScaledVector(a, 0.036 * (1 - 1 / u - m));
      const v = y.clone().addScaledVector(a, -0.036 * (1 - 1 / u - m));
      tri(10988887, b, w, v);
      if (p < u - 1) tri(7641418, w, x, v);
      for (const M of [-1, 1]) {
        const C = Math.sin(t * 17 + p * 2.51 + M * 3.85);
        const z = (0.16 + 0.43 * Math.sin(jo * m)) * (1 + 0.14 * C) * (1 - 0.48 * m);
        const k = h(m + 0.09)
          .addScaledVector(o, 0.13 + 0.22 * m)
          .addScaledVector(a, M * z)
          .addScaledVector(Vl, -0.18 - 0.53 * z + 0.08 * C);
        const A = h(m + 0.063).lerp(k, 0.51).addScaledVector(Vl, 0.074);
        tri(f[(t + p + M + 1) % 3], g, y, A);
        tri(f[(t + p + 1) % 3], g, A, k);
        tri(f[(t + p + 2) % 3], A, y, k);
      }
    }
  }
}

function yg({ box, path, rod }: ColoredGeometryBuilder): void {
  box(ns, 0, 0.08, 0, 0.37, 0.16, 0.42);
  box($i, 0, 0.61, 0, 0.26, 1.03, 0.31);
  for (const s of [0.29, 0.51]) box(y2, 0, s, 0, 0.27, 0.085, 0.32);
  box(ns, 0, 2.85, 0, 0.17, 4.24, 0.22);
  box($i, 0, 2.93, 0.042, 0.195, 3.47, 0.1);
  box(ln, 0, 4.86, 0, 0.23, 0.18, 0.33);
  path(ns, 0.107, [0, 4.88, 0], [0.23, 5.54, 0.26], [0.74, 5.98, 0.84], [1.21, 5.98, 1.27]);
  rod(ln, [0, 4.53, 0], [0.81, 5.98, 0.91], 0.046);
  box($i, 1.18, 6, 1.21, 0.94, 0.16, 0.55);
  box(ln, 1.18, 6.09, 1.21, 0.63, 0.046, 0.52);
}

function bg({ box, rod }: ColoredGeometryBuilder): void {
  box(16777215, 0, 2.96, 0.04, 0.201, 3.18, 0.039);
  box(16777215, 0, 1.08, 0, 0.271, 0.075, 0.32);
  rod(16777215, [0.04, 4.95, -0.085], [0.29, 5.59, 0.18], 0.036);
  for (const t of [1.08, 1.33]) box(16777215, 1.18, 5.902, t, 0.81, 0.046, 0.172);
}

function wg({ box }: ColoredGeometryBuilder): void {
  for (const e of [-0.81, 0.81]) {
    box(ns, 0, 0.21, e, 0.39, 0.42, 0.14);
    box(ln, 0.18, 0.53, e, 0.09, 0.65, 0.1);
  }
  for (const e of [-0.16, 0, 0.16]) box(10201797, e, 0.447, 0, 0.145, 0.093, 2.27);
  box(ns, 0.193, 0.742, 0, 0.088, 0.226, 2.28);
}

function xg({ box, path, rod }: ColoredGeometryBuilder): void {
  box($i, 0, 0.095, 0, 0.46, 0.19, 1.7);
  box(5792621, 0, 0.82, 0.16, 0.408, 1.42, 1.23);
  box(ns, 0, 1.55, 0.16, 0.456, 0.085, 1.31);
  for (const s of [-1, 1]) {
    box($i, s * 0.209, 0.99, 0.37, 0.033, 0.73, 0.59);
    for (let n = 0; n < 5; n += 1) box(ln, s * 0.223, 0.711 + n * 0.121, 0.37, 0.035, 0.034, 0.535);
    box(y2, s * 0.21, 0.482, 0.16, 0.026, 0.096, 1.205);
    box(ns, s * 0.227, 0.996, -0.208, 0.035, 0.47, 0.231);
  }
  rod(8797232, [0, 0.14, -0.646], [0, 1.21, -0.646], 0.166);
  for (const s of [0.28, 0.81, 1.09]) rod(ln, [0, s, -0.646], [0, s + 0.054, -0.646], 0.179);
  path(y2, 0.058, [0, 1.19, -0.646], [0, 1.42, -0.646], [0, 1.42, -0.4]);
  path(
    $i,
    0.04,
    [0, 0.68, -0.647],
    [-0.05, 0.65, -1.05],
    [-0.13, 0.043, -1.34],
    [-0.16, 0.043, -1.68],
    [0.086, 0.043, -1.95],
    [0.15, 0.043, -1.32],
    [0.04, 0.043, -0.79],
  );
}

function vg({ box, rod }: ColoredGeometryBuilder): void {
  box($i, 0, 0.1, 0, 3.46, 0.2, 2.46);
  box(ns, 0, 0.55, 0, 3.07, 0.82, 2.1);
  box(jh, 0, 1.02, 0, 3.52, 0.113, 2.54);
  for (const t of [-1, 1]) {
    for (const s of [-1, 1]) {
      box(ln, 1.43 * t, 1.85, 0.91 * s, 0.107, 1.73, 0.107);
      box($i, 1.43 * t, 2.54, 0.91 * s, 0.186, 0.334, 0.186);
    }
  }
  box($i, 0, 2.7, 0, 3.94, 0.17, 2.89);
  box(ns, 0, 2.91, 0, 3.58, 0.27, 2.56);
  box(ns, 0, 1.37, 0, 2.55, 0.58, 0.52);
  box($i, 0, 1.697, 0, 2.65, 0.104, 0.61);
  for (let t = 0; t < 8; t += 1) {
    const s = (t - 3.5) * 0.29;
    rod(b1[t % 6], [s, 1.74, 0], [s, 2.02, 0], 0.102, 0.071);
    rod(ln, [s, 2.02, 0], [s, 2.09, 0], 0.044);
  }
  for (const t of [-1, 1]) box(jh, 1.07 * t, 1.175, 0.76 * t, 0.37, 0.206, 0.257);
}

// Vendor `Vl` (split L1086): lamp rod axis, shared by gg.
const Vl = new Js(0, 1, 0);

interface NeonGeometryRegistry {
  h0: Map<string, BufferGeometry>;
  cg: { wyvern: BufferGeometry; wyvernWing: BufferGeometry } | null;
}

const registry: NeonGeometryRegistry = { h0: new Map(), cg: null };

/** Vendor `kg` geometry registration: nv* + nvRing/nvGem. Idempotent. */
export function ensureNeonGeometries(): Map<string, BufferGeometry> {
  if (registry.h0.size > 0) return registry.h0;
  const makers: Record<string, (b: ColoredGeometryBuilder) => void> = {
    nvPalm: mg,
    nvCrown: gg,
    nvLamp: yg,
    nvLampLED: bg,
    nvSeat: wg,
    nvGrid: xg,
    nvBar: vg,
  };
  for (const [name, maker] of Object.entries(makers)) {
    registry.h0.set(name, buildColoredGeometry(maker));
  }
  registry.h0.set("nvRing", new TorusGeometry(1, 0.038, 5, 32));
  registry.h0.set("nvGem", new OctahedronGeometry(1));
  return registry.h0;
}

/** Vendor `lg()` cached wyvern map (split L1080-1081). */
export function ensureWyvernGeometries(): { wyvern: BufferGeometry; wyvernWing: BufferGeometry } {
  if (!registry.cg) registry.cg = buildWyvernGeometry();
  return registry.cg;
}

// --- neon base geometries (split L1115-1118) ---
export const Ag = new TorusGeometry(1, 0.019, 5, 40);
export const Tg = new CylinderGeometry(1, 1, 1, 36);
export const Pg = new CylinderGeometry(1, 1, 1, 10, 1, false, 0, Math.PI / 4);
export const Ig = new TubeGeometry(
  new CatmullRomCurve3([new Vector3(-0.5, 0, 0), new Vector3(-0.25, -0.74, 0), new Vector3(0, -1, 0), new Vector3(0.25, -0.74, 0), new Vector3(0.5, 0, 0)]),
  12,
  0.025,
  4,
);
const ag = new PlaneGeometry(1, 1);

export interface NeonBatchLike {
  type: string;
  items: readonly (Item | { i: number; rect?: [number, number, number, number] })[];
}

/**
 * Vendor `jg(batch)` = exported `Gf`: batch type -> geometry.
 * `ncAd`/`ncPrint`/`ncTall` return an atlasRect clone of the unit plane using each item.rect.
 * `nv*`/`wyvern` resolve through the geometry registries; unknown types return undefined.
 */
export function neonGeometryOf(batch: NeonBatchLike): BufferGeometry | undefined {
  const e = batch.type;
  if (e === "ncRing") return Ag;
  if (e === "ncWire") return Ig;
  if (e === "ncCorner" || e === "ncArc") return Pg;
  if (e === "ncDrum") return Tg;
  if (e === "ncAd" || e === "ncPrint" || e === "ncTall") return attachAtlasRect(ag, batch.items);
  ensureNeonGeometries();
  const base = registry.h0.get(e);
  if (base) return base;
  if (e === "wyvern" || e === "wyvernWing") return ensureWyvernGeometries()[e];
  return undefined;
}

export const Gf = neonGeometryOf;

/**
 * Vendor `Lg`/`Rg`/`kg` mats part + `ef` atlas materials:
 *  - `kg`: shared Lambert vertexColors for nv* (nvCrown special), basic nvLampLED/nvRing,
 *    phong nvGem.
 *  - `dg`: wyvern/wyvernWing Lambert (wing transparent .89, no depthWrite).
 *  - `Lg`: shared bright basic 2.36 for ncTube/ncRing/ncArc; Lambert for ncDrum/ncCorner/ncWire.
 *  - `Rg`: ncAd/ncPrint/ncTall from `neon-screens/type/tall.webp` + atlasRect patch,
 *    color 1.19 / 1.55 / 1.19 (D6: only these 3 webp; tokyo-* not used by split).
 */
export function createNeonMaterials(mats: Record<string, Material>, textures?: AssetTextures): void {
  ensureNeonGeometries();
  const t = new MeshLambertMaterial({ vertexColors: true });
  for (const s of ["nvPalm", "nvCrown", "nvLamp", "nvLampLED", "nvSeat", "nvGrid", "nvBar"]) {
    mats[s] = t;
  }
  mats.nvCrown = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, emissive: 530708 });
  mats.nvLampLED = new MeshBasicMaterial({ vertexColors: true, color: new Color().setScalar(2.32) });
  mats.nvRing = new MeshBasicMaterial({ color: new Color().setScalar(2.24) });
  mats.nvGem = new MeshPhongMaterial({ flatShading: true, emissive: 3675708, specular: 16767732, shininess: 8 });

  const wyvernMat = { vertexColors: true, side: DoubleSide };
  mats.wyvern = new MeshBasicMaterial(wyvernMat);
  mats.wyvernWing = new MeshBasicMaterial({ ...wyvernMat, transparent: true, opacity: 0.89, depthWrite: false });
  mats.wyvernWing.forceSinglePass = true;

  const bright = new MeshBasicMaterial({ color: new Color().setScalar(2.36) });
  mats.ncTube = bright;
  mats.ncRing = bright;
  mats.ncArc = bright;
  mats.ncDrum = new MeshLambertMaterial();
  mats.ncCorner = new MeshLambertMaterial();
  mats.ncWire = new MeshLambertMaterial();

  if (!mats.ncAd) {
    for (const name of ["ncAd", "ncPrint", "ncTall"] as const) {
      const texture = textures?.neon[name];
      if (texture) {
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = 4;
      }
      const material = atlasMaterial(texture);
      material.color.setScalar(name === "ncPrint" ? 1.55 : 1.19);
      mats[name] = material;
    }
  }
}

