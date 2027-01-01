/**
 * Vendor-aligned damage edges / fracture cross-sections (`og`, Phase 3a).
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split pretty L7261-7873 (`sg` geometry builders + `ng` instanced batch + `og` class).
 *   Full port of the pure data/render-independent logic: dirty/changed tracking,
 *   `draw(cameraPos, playerPos)`, `build(block, out)` (post/jamb/head/sill/slab/roof +
 *   dead-tile rims), `stats()`, `clear()`, and the procedural fracture geometry builders
 *   (`Qm` for post/jamb/head/sill, `eg` for slab/roof).
 *
 * Works in Node (BufferGeometry/InstancedMesh are headless); broken-brick shader patch is
 * applied through the shared `patchMaterial` (yn=Ro) for visual parity in 3b.
 */
// branch-justification: ①断面种类（post/jamb/head/sill/slab/roof）与状态字段（wall/lintel/
//   roof/tiles/facades）是 vendor `og` 冻结的分支标签，必须字面量才能重放 M2 124 快照与
//   edges.stats；②配置化会让 destroy-oracle 对拍失去锚点。
import {
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  Vector3,
  type Material,
} from "three";
import { patchMaterial } from "../render/materials";

const PI = Math.PI;
const X3 = (i: number): number => Math.imul(i ^ (i >>> 16), 73244475) >>> 0;

const Zm = [
  [12093292, 13408888, 12219992, 9725523, 12814950, 13869444],
  [10044981, 8863536, 11821123, 10307894, 7946551, 11555126],
  [12019010, 13140053, 10178874, 9982527, 13333844, 12875086],
  [8750466, 10461080, 9408916, 12037536, 8750474, 11117463],
].map((row) => row.map((c) => new Color(c)));
const Km = [15127991, 11891801, 15521197, 12830146].map((c) => new Color(c));
const W3 = new Color(10194044);
const Q3 = new Color(5588543);
const Xm = [9994861, 13087636, 10785921, 8617333, 9867918, 11841444];
const Ym = [7502209, 10593958, 9868947, 7632504, 9277069, 11118753];
const Eh = [5987165, 12959150, 7366753, 11840927, 6777191];

const ys = (c: Color, k: number): Color => c.clone().multiplyScalar(k);

function y1(i: number, e: number): number {
  const t = Math.round((i >> 16) * e);
  const s = Math.round(((i >> 8) & 255) * e);
  const n = Math.round((i & 255) * e);
  return (t << 16) | (s << 8) | n;
}

type Pt = number[];

function Jm(
  emit: TripleEmit,
  rng: () => number,
  t: Pt,
  s: Pt,
  n: Pt,
  o: number,
): void {
  const a = t.map((f, u) => (f + s[u] + n[u]) / 3);
  const r = (f: Pt): Pt => {
    const u = 0.34 + rng() * 0.4;
    return f.map((p, m) => a[m] + (p - a[m]) * u);
  };
  const l = r(t);
  const c = r(s);
  const d = r(n);
  const h = [a[0], a[1], a[2] + 0.012 + rng() * 0.023];
  emit(l, c, h, y1(o, 0.84));
  emit(c, d, h, y1(o, 0.68));
  emit(d, l, h, o);
}

function $m(emit: TripleEmit, rng: () => number, t: number, s: number): void {
  const n = 0.011 + rng() * 0.006;
  const o = rng() * PI;
  const a = (f: number, u: number, p: number): Pt[] =>
    Array.from({ length: 5 }, (_m, g) => {
      const y = o + g * PI * 0.4;
      return [f + Math.cos(y) * n, u + Math.sin(y) * n, p];
    });
  const r = s + 0.072 + rng() * 0.049;
  const l = r + 0.105 + rng() * 0.058;
  const c = [
    a(t, -0.108, -0.027),
    a(t, -0.127, r),
    a(t + rng() * 0.125 - 0.062, -0.16 - rng() * 0.083, l),
  ];
  const d = rng() < 0.55 ? 8672321 : 6575701;
  for (let f = 0; f < 2; f += 1) {
    const u = c[f];
    const p = c[f + 1];
    for (let m = 0; m < 5; m += 1) {
      const g = (m + 1) % 5;
      const y = y1(
        d,
        (f ? 1 : 0.86) * (0.94 + 0.23 * Math.sin(o + (m + 0.5) * PI * 0.4)),
      );
      emit(u[m], u[g], p[g], y);
      emit(u[m], p[g], p[m], y);
    }
  }
  const h = c[2];
  for (let f = 1; f < 4; f += 1) emit(h[0], h[f], h[f + 1], 10127744);
}

function _m(emit: TripleEmit, rng: () => number, t: number, s: number): void {
  const n = (h: number, f: number, u: number): Pt[] => [
    [h - u, -0.003, f],
    [h, 0.008, f],
    [h + u, -0.003, f],
  ];
  const o = (h: Pt[], f: Pt[]): void => {
    for (let u = 0; u < 2; u += 1) {
      const p = u ? 4407105 : 6445135;
      emit(h[u], h[u + 1], f[u], p);
      emit(h[u + 1], f[u + 1], f[u], p);
    }
  };
  const a = rng() > 0.5 ? 1 : -1;
  const r = n(t, s, 0.024);
  const l = n(t + a * 0.071, s - 0.126, 0.017);
  const c = n(t - a * 0.032, s - 0.241, 0.012);
  const d = n(t + a * 0.075, s - 0.365, 0.009);
  o(r, l);
  o(l, c);
  o(c, d);
  o(d, n(t + a * (0.075 + rng() * 0.146), s - 0.461 - rng() * 0.18, 0.003));
  o(l, n(t + a * (0.203 + rng() * 0.117), s - 0.226, 0.004));
}

type TripleEmit = (a: Pt, b: Pt, c: Pt, color: Color | number) => void;

function eg(emit: TripleEmit, rng: () => number, roof: boolean): void {
  const s = roof ? Ym : Xm;
  const n: Pt[][] = [];
  const o = 10;
  let a = 2;
  for (let r = 0; r <= o; r += 1) {
    const l = -1.497 + (r * 2.994) / o + (r && r < o ? (rng() - 0.5) * 0.189 : 0);
    const c = 0.022 + 0.245 * rng() ** 1.48;
    const d = 0.067 + rng() * 0.179;
    const h = r && r < o ? (d - 0.156) * 0.36 : 0;
    const f: Pt[] = [
      [l, -0.027, -d],
      [l, 0.012 + rng() * 0.013, -d * 0.64],
      [l, 0.005 + rng() * 0.012, c * (0.51 + rng() * 0.43)],
      [l + h * 0.36, -0.034 - rng() * 0.041, 0.011 + c * (0.71 + rng() * 0.423)],
      [l + h * 0.72, -0.105 - rng() * 0.058, 0.014 + c * (0.67 + rng() * 0.461)],
      [l + h, -0.242 - rng() * 0.013, 0.012 + c * (0.42 + rng() * 0.58)],
      [l + h, -0.224, -0.089 - c],
    ];
    n.push(f);
    if (r > 2 && r < o - 1 && f[2][2] < n[a][2][2]) a = r;
  }
  for (let r = 0; r < o; r += 1) {
    const l = n[r];
    const c = n[r + 1];
    const d = 0.795 + Math.min(0.21, (l[4][2] + c[4][2]) * 0.66);
    const h = r % 2 === 0 ? 3 + Math.floor(rng() * 2) : -1;
    for (let f = 0; f < 6; f += 1) {
      const u = s[f];
      const p = f === 3 ? d : d * 0.57 + 0.43;
      const m = y1(u, p * (0.923 + rng() * 0.177));
      const g = y1(u, p * (0.897 + rng() * 0.184));
      const y = rng() < 0.5;
      const b = y ? c[f + 1] : c[f];
      emit(l[f], l[f + 1], b, m);
      if (y) emit(l[f], c[f + 1], c[f], g);
      else emit(c[f], l[f + 1], c[f + 1], g);
      if (f === h) Jm(emit, rng, l[f], l[f + 1], b, Eh[Math.floor(rng() * Eh.length)]);
    }
  }
  for (const r of [0, o]) {
    const l = n[r];
    const c = [l[0][0], -0.115, 0.004];
    for (let d = 0; d < l.length; d += 1) {
      const h = l[d];
      const f = l[(d + 1) % l.length];
      emit(c, r ? h : f, r ? f : h, 7564906);
    }
  }
  if (rng() < 0.56) _m(emit, rng, n[a][1][0], n[a][1][2]);
  if (rng() < 0.41) {
    const r = n[1 + Math.floor(rng() * (o - 1))];
    $m(emit, rng, r[4][0], Math.max(r[3][2], r[4][2]));
  }
}

function Lc(
  emit: TripleEmit,
  rng: () => number,
  t: Color,
  s: number,
  n: number,
  o: number,
  a: number,
  r: number,
  l: number,
): void {
  const c = n - s;
  const d = a - o;
  const h = Math.min(c * 0.61, d * 0.57) * l;
  const f: Pt[][] = [];
  for (const m of [1, -1]) {
    const g = m * (r + rng() * 0.007);
    const y = a - h * rng() * 0.63;
    const b: Pt[] = [
      [o, s, g],
      [y - h * (0.2 + rng() * 0.52), s, g],
      [y, s + c * (0.09 + 0.21 * rng()), g - m * h * 0.39],
      [y - 0.36 * h * rng(), n - c * (0.06 + 0.27 * rng()), g - m * h * 0.61],
      [y - h * (0.34 + 0.62 * rng()), n, g],
      [o, n, g],
    ];
    f.push(b);
    const [w, x, v, M, C, z] = b;
    const k = (A: Pt, T: Pt, I: Pt, E: number): void =>
      m > 0 ? emit(A, T, I, ys(t, E)) : emit(A, I, T, ys(t, E));
    k(w, x, C, 0.94);
    k(w, C, z, 1);
    k(x, v, M, 0.63 + 0.3 * rng());
    k(x, M, C, 1.24);
    if (d > 0.19 && rng() < 0.46) {
      const A = o + d * (0.12 + rng() * 0.14);
      const T = g + m * 0.0028;
      const I: Pt = [A, s, T];
      const E: Pt = [A + d * 0.13, s + c * 0.37, T];
      const L: Pt = [A + d * 0.07, s + c * 0.51, T];
      const B: Pt = [A + d * 0.24, s + c * (0.72 + 0.25 * rng()), T];
      const S = (P: Pt, N: number): Pt => [P[0] + N, P[1], P[2]];
      k(I, S(I, 0.014), E, 0.36);
      k(E, S(I, 0.014), S(E, 0.009), 0.46);
      k(E, S(E, 0.009), L, 0.42);
      k(L, S(E, 0.009), S(L, 0.008), 0.4);
      k(L, S(L, 0.008), B, 0.45);
      if (rng() > 0.5) k(E, S(E, 0.008), [E[0] + d * 0.15, s + c * 0.5, T], 0.55);
    }
  }
  const [u, p] = f;
  for (let m = 0; m < 6; m += 1) {
    const g = (m + 1) % 6;
    const y = u[m];
    const b = p[m];
    const w = p[g];
    const x = u[g];
    const v = [0.66, 0.9, 1.18, 1.27, 1.09, 0.7][m];
    if (m === 2) {
      const M: Pt = [
        a - h * (0.2 + rng() * 0.8),
        s + c * 0.49,
        (rng() - 0.5) * r * 0.89,
      ];
      emit(y, b, M, ys(t, 0.74));
      emit(b, w, M, ys(t, 1.2));
      emit(w, x, M, ys(t, 0.94));
      emit(x, y, M, ys(t, 1.42));
    } else {
      emit(y, b, w, ys(t, v));
      emit(y, w, x, ys(t, v * 0.94));
    }
  }
}

function Ih(
  emit: TripleEmit,
  e: number,
  t: number,
  s: number,
  n: number,
  o: number,
  a: Color,
): void {
  const r: Pt = [e, s, o];
  const l: Pt = [t, s, o];
  const c: Pt = [e, n, o];
  const d: Pt = [t, n, o];
  const h: Pt = [e, s, -o];
  const f: Pt = [t, s, -o];
  const u: Pt = [e, n, -o];
  const p: Pt = [t, n, -o];
  emit(r, l, d, a);
  emit(r, d, c, a);
  emit(f, h, u, a);
  emit(f, u, p, a);
  emit(l, f, p, a);
  emit(l, p, d, a);
}

function Wm(
  emit: TripleEmit,
  rng: () => number,
  t: Color,
  s: number,
  n: number,
  o: number,
  a: boolean,
): void {
  for (const r of [-1, 1]) {
    const l = a ? 0.064 : 0.128;
    const c = r * (0.226 + 0.008 * rng());
    const d = o * (0.08 + 0.38 * rng());
    const h: Pt = [-l * rng(), s, c];
    const f: Pt = [d, s, c];
    const u: Pt = [
      d * (0.15 + 0.64 * rng()),
      s + (n - s) * (0.24 + 0.59 * rng()),
      c + r * 0.01,
    ];
    const p: Pt = [-0.016 - l * rng(), n, c];
    const m: Pt = [-0.012, n, c];
    const g = (y: Pt, b: Pt, w: Pt, x: Color | number): void =>
      r > 0 ? emit(y, b, w, x) : emit(y, w, b, x);
    g(h, f, u, ys(t, 0.94));
    g(h, u, p, t);
    g(u, m, p, ys(t, 0.88));
    g(f, [d + 0.027, s, r * 0.199], u, W3);
    if (rng() < 0.33) {
      const y: Pt = [-0.009, s, c + r * 0.006];
      const b: Pt = [-0.031, (s + n) / 2, c + r * 0.01];
      g(y, [0.003, s, c + r * 0.006], b, Q3);
      g(b, [-0.017, b[1], b[2]], [-l * 0.63, n, c + r * 0.009], Q3);
    }
  }
}

function Qm(emit: TripleEmit, rng: () => number, kind: string, styleIdx: number): void {
  const n = Zm[styleIdx];
  const o = styleIdx === 3;
  const a = (): Color => ys(n[Math.floor(rng() * n.length)], 0.88 + rng() * 0.24);
  if (kind === "post" || kind === "jamb") {
    const u = kind === "post" ? 3.37 : 0.717;
    const p = kind === "post" ? (o ? 10 : styleIdx === 1 ? 19 : 15) : 3;
    const m = u / p;
    const g = rng() * 6.28;
    const y = rng() < 0.5 ? 1 : 0;
    const b = o ? 0.004 : 0.015;
    const w = 0.25 + 0.5 * rng();
    let x = 0;
    for (let v = 0; v < p; v += 1) {
      const M = v * m;
      const C = (v + y) % 2;
      const z = (v + 0.5) / p;
      const k = Math.max(0, 1 - Math.min(z, 1 - z) * 4);
      const A = 0.5 + 0.5 * Math.cos(g + v * 0.73);
      const T = Math.max(0, 1 - Math.abs(z - w) * 6);
      let I = 0.053 + 0.164 * A + rng() * 0.102 + C * (0.015 + rng() * 0.169) + k * 0.225;
      I *= 1 - 0.77 * T;
      if (rng() < 0.19 && v && v < p - 1) I *= 0.31;
      if (o) I *= 0.71;
      const E = 0.195 + rng() * 0.02;
      if (v) {
        Ih(emit, -0.048, Math.max(0.025, Math.min(x, I) - 0.05), M - b * 0.58, M + b * 0.58, 0.189, o ? Q3 : W3);
      }
      Lc(emit, rng, a(), M + b * 0.5, M + m - b * 0.5, -0.048 - rng() * 0.05, I, E, o ? 1.26 : 1.03);
      if (rng() < (styleIdx === 1 ? 0.34 : 0.91)) Wm(emit, rng, Km[styleIdx], M, M + m, I, o);
      x = I;
    }
    return;
  }
  const r = kind === "head";
  const l: TripleEmit = (u, p, m, g) => {
    const y = (b: Pt): number[] => [-b[1], b[0], b[2]];
    emit(y(u), y(p), y(m), g);
  };
  const c = o ? 6 : 7;
  const d = 3 / c;
  const h: number[] = [];
  const f = o ? 0.004 : 0.013;
  for (let u = 0; u < c; u += 1) {
    const p = -1.5 + u * d;
    const m = u === 0 || u === c - 1 ? 1.12 : 0.29 + rng() * 0.84;
    const g = (r ? 0.14 : 0.223) * m * (o ? 0.78 : 1);
    h.push(g);
    Lc(emit, rng, a(), p + f * 0.5, p + d - f * 0.5, -0.044, g, 0.187 + rng() * 0.013, 1.17);
    if (u) Ih(l, -0.03, Math.max(0.01, Math.min(g, h[u - 1]) - 0.046), p - f * 0.6, p + f * 0.6, 0.179, W3);
  }
  if (!o) {
    for (let u = 1; u < c; u += 1) {
      const p = u === 1 || u === c - 1;
      if (rng() > (p ? 0.91 : r ? 0.12 : 0.24)) continue;
      const m = -1.5 + u * d;
      const g = Math.min(h[u - 1], h[u]) * 0.57;
      Lc(emit, rng, a(), m - d * 0.48, m + d * 0.48, g - 0.018, g + (r ? 0.16 : 0.21) * (0.69 + rng() * 0.48), 0.176 + rng() * 0.013, 1.2);
    }
  }
}

/** Vendor `sg(kind, styleIdx, variant)`: fracture piece BufferGeometry. */
export function buildEdgeGeometry(kind: string, styleIdx: number, variant: number): BufferGeometry {
  let s = X3(71 + variant * 11 + styleIdx * 907 + kind.charCodeAt(0) * 173);
  const rng = (): number => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const pos: number[] = [];
  const col: number[] = [];
  const c = new Color();
  const emit: TripleEmit = (a, b, d, u) => {
    const { r, g, b: bl } = c.set(u as any);
    pos.push(...a, ...b, ...d);
    for (let i = 0; i < 3; i += 1) col.push(r, g, bl);
  };
  if (kind === "slab" || kind === "roof") eg(emit, rng, kind === "roof");
  else Qm(emit, rng, kind, styleIdx);
  const out = new BufferGeometry();
  out.setAttribute("position", new Float32BufferAttribute(pos, 3));
  out.setAttribute("color", new Float32BufferAttribute(col, 3));
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

interface EdgeItem {
  batch: EdgeBatch;
  index: number;
  key: number;
}

class EdgeBatch {
  scene: any;
  material: Material;
  key: string;
  geometry: BufferGeometry;
  items: EdgeItem[] = [];
  mesh?: InstancedMesh;
  private readonly tmpMatrix = new Object3D().matrix;
  private readonly tmpColor = new Color();

  constructor(scene: any, material: Material, key: string, geometry: BufferGeometry) {
    this.scene = scene;
    this.material = material;
    this.key = key;
    this.geometry = geometry;
    this.grow(8);
  }

  grow(size: number): void {
    const old = this.mesh;
    const mesh = new InstancedMesh(this.geometry, this.material, size);
    mesh.count = this.items.length;
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, new Color(0));
    mesh.instanceColor?.setUsage(DynamicDrawUsage);
    if (old) {
      mesh.instanceMatrix.array.set(old.instanceMatrix.array as any);
      if (mesh.instanceColor && old.instanceColor) mesh.instanceColor.array.set(old.instanceColor.array as any);
      old.removeFromParent();
      old.dispose();
    }
    mesh.name = "break_" + this.key;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.mesh = mesh;
    this.scene?.add?.(mesh);
  }

  put(owner: EdgeItem[], matrix: any, key: number, shade: number): void {
    if (!this.mesh) return;
    if (this.items.length === this.mesh.instanceMatrix.count) this.grow(this.items.length * 2);
    const o: EdgeItem = { batch: this, index: this.items.length, key };
    this.items.push(o);
    owner.push(o);
    this.mesh.setMatrixAt(o.index, matrix);
    this.mesh.setColorAt(o.index, this.tmpColor.setScalar(shade));
  }

  remove(item: EdgeItem): void {
    if (!this.mesh) return;
    const t = this.items.pop();
    if (!t || t === item) return;
    this.mesh.getMatrixAt(t.index, this.tmpMatrix);
    this.mesh.getColorAt(t.index, this.tmpColor);
    this.mesh.setMatrixAt(item.index, this.tmpMatrix);
    this.mesh.setColorAt(item.index, this.tmpColor);
    t.index = item.index;
    this.items[item.index] = t;
  }

  flush(): void {
    const e = this.mesh;
    if (!e) return;
    e.count = this.items.length;
    e.visible = e.count > 0;
    e.boundingSphere = null;
    if (!e.count) return;
    for (const t of [e.instanceMatrix, e.instanceColor]) {
      if (!t) continue;
      const ta = t as any;
      ta.clearUpdateRanges?.();
      ta.addUpdateRange?.(0, e.count * t.itemSize);
      t.needsUpdate = true;
    }
  }
}

const TG_STYLE = [0, 3, 1, 2, 0, 3, 2, 0];
const IG_NEIGHBORS: readonly [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
const EDGE_OBJ = new Object3D();
const EDGE_MATRIX = new Object3D().matrix;

export interface EdgesOptions {
  /** Pass false for pure data use (skip creating the shared fracture material). */
  material?: boolean;
}

/** Vendor `og`: damaged edges / fracture cross-section instanced batches. */
export class DamageEdges {
  scene: any;
  material: Material;
  batches = new Map<string, EdgeBatch>();
  blocks = new Map<any, { slots: EdgeItem[]; failed: number; active: boolean }>();
  dirty = new Set<any>();
  changed = new Set<EdgeBatch>();

  constructor(scene?: any, opts: EdgesOptions = {}) {
    this.scene = scene;
    if (opts.material === false) {
      this.material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    } else {
      const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
      material.userData.look = "fracture";
      patchMaterial(material);
      this.material = material;
    }
  }

  clear(): void {
    for (const e of this.batches.values()) {
      e.items.length = 0;
      e.flush();
    }
    this.dirty.clear();
    this.blocks.clear();
    this.changed.clear();
  }

  stats(): { edges: number; triangles: number; batches: number } {
    let e = 0;
    let t = 0;
    let s = 0;
    for (const { mesh } of this.batches.values()) {
      if (!mesh || !mesh.count) continue;
      e += mesh.count;
      s += 1;
      const posAttr = (mesh.geometry as BufferGeometry).attributes.position;
      t += (posAttr.count / 3) * mesh.count;
    }
    return { edges: e, triangles: t, batches: s };
  }

  draw(cameraPos: any, playerPos: any): void {
    const s = (pos: any, active: boolean): boolean => {
      if (!cameraPos) return true;
      const a = active ? 120 : 108;
      const r = (l: any): boolean => (l.x - pos.x) ** 2 + (l.z - pos.z) ** 2 < a * a;
      return r(cameraPos) || (!!playerPos && r(playerPos));
    };
    for (const [block, o] of this.blocks) {
      if (block.failed !== o.failed || s(block, o.active) !== o.active) this.dirty.add(block);
    }
    for (const block of this.dirty) {
      const o = this.blocks.get(block);
      if (o) {
        for (const l of o.slots) {
          l.batch.remove(l);
          this.changed.add(l.batch);
        }
      }
      if (block.failed === 0) {
        this.blocks.delete(block);
        continue;
      }
      const slots: EdgeItem[] = [];
      const active = s(block, o?.active ?? false);
      if (active) this.build(block, slots);
      this.blocks.set(block, { slots, failed: block.failed, active });
    }
    for (const b of this.changed) b.flush();
    this.changed.clear();
    this.dirty.clear();
  }

  build(block: any, out: EdgeItem[]): void {
    const put = (
      kind: string,
      id: number,
      c: number,
      x: number,
      y: number,
      z: number,
      yaw: number,
      head = false,
    ): void => {
      const isSlab = kind === "slab" || kind === "roof";
      const g = X3(X3(id * 37 + c + 173));
      const styleIdx = isSlab ? 0 : TG_STYLE[block.style] ?? 0;
      const variant = g % (kind === "jamb" ? 2 : 5);
      const key = kind + "_" + styleIdx + "_" + variant;
      let batch = this.batches.get(key);
      if (!batch) {
        batch = new EdgeBatch(this.scene, this.material, key, buildEdgeGeometry(kind, styleIdx, variant));
        this.batches.set(key, batch);
      }
      EDGE_OBJ.position.set(x, y, z);
      EDGE_OBJ.rotation.set(0, yaw, head ? PI : 0, "YXZ");
      EDGE_OBJ.updateMatrix();
      batch.put(out, EDGE_OBJ.matrix, id * 16 + c, 0.91 + (0.18 * ((g >>> 9) % 257)) / 256);
      this.changed.add(batch);
    };
    const alive = (p: any): boolean => !!p && !p.dead && p.f < block.failed;
    for (let r = 0; r < block.floors && r < block.failed; r += 1) {
      const l = block.facades[r];
      const c = block.tiles[r];
      const d = block.tiles[r + 1];
      for (let h = 0; h < 24; h += 1) {
        const f = l[h];
        if (!f) continue;
        const u = Math.floor(h / 6);
        const p = h % 6;
        const m = u < 2;
        const g = u % 2 ? 1 : -1;
        const y = r * 3.6 + 0.16;
        const b = m ? (g === 1 ? 0 : PI) : (g * PI) / 2;
        const w = d?.[f.tile];
        const x = r ? block.facades[r - 1]?.[h] : undefined;
        if (!f.dead) {
          if (r + 1 >= block.failed || (w != null && w.dead && r + 1 === block.floors)) {
            put("sill", f.id, 6, f.x, y + 3.6, f.z, b);
          }
          continue;
        }
        const v = f.kind === "lintel";
        for (const C of [-1, 1]) {
          const z = p + C < 0 || p + C === 6;
          const k = z
            ? l[((m ? 2 : 0) + (C > 0 ? 1 : 0)) * 6 + (g > 0 ? 5 : 0)]
            : l[h + C];
          if (!alive(k)) continue;
          const A = v || k.kind === "lintel";
          const T = C * (z ? 1.18 : 1.5);
          put(
            A ? "jamb" : "post",
            f.id,
            C < 0 ? 0 : 1,
            f.x + (m ? T : 0),
            y + (A ? 2.653 : 0),
            f.z + (m ? 0 : T),
            m ? (C < 0 ? 0 : PI) : (C * PI) / 2,
          );
        }
        if (!v && (alive(c?.[f.tile]) || alive(x))) put("sill", f.id, 2, f.x, y, f.z, b);
        const M = alive(w);
        if (M || alive(block.facades[r + 1]?.[h])) {
          put("head", f.id, 3, f.x, y + (M ? 3.37 : 3.6), f.z, b, true);
        }
        if (!v && r && alive(c?.[f.tile])) {
          put("slab", f.id, 4, f.x + (m ? 0 : g * 0.14), y, f.z + (m ? g * 0.14 : 0), b);
        }
        if (M && (r + 1 === block.floors || alive(block.facades[r + 1]?.[h]))) {
          put(
            r + 1 === block.floors ? "roof" : "slab",
            f.id,
            5,
            f.x + (m ? 0 : g * 0.14),
            y + 3.6,
            f.z + (m ? g * 0.14 : 0),
            b,
          );
        }
      }
    }
    for (let r = 1; r < block.tiles.length && r < block.failed; r += 1) {
      const l = block.tiles[r];
      for (const c of l) {
        if (c == null || !c.dead) continue;
        for (let d = 0; d < 4; d += 1) {
          const [h, f] = IG_NEIGHBORS[d];
          const u = Math.floor(c.tile / 6) + h;
          const p = (c.tile % 6) + f;
          if (u < 0 || u > 5 || p < 0 || p > 5 || !alive(l[u * 6 + p])) continue;
          put(
            r === block.floors ? "roof" : "slab",
            c.id,
            d,
            c.x + h * 1.5,
            c.box.max.y,
            c.z + f * 1.5,
            Math.atan2(-h, -f),
          );
        }
      }
    }
  }
}

/** Exposed for tests: vendor `sg` hash helper. */
export { X3 as edgeHash, EDGE_MATRIX };
