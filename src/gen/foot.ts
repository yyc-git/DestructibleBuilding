/**
 * Foot / sole shape helpers (`C2` / `Xn` / `kb` and their dependencies).
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json） split offsets 285885-294400: `l4`/`pb`/`gb` pressure maps,
 * `Xh`/`Uc`/`Yh`/`xb`/`vb` sole sampling, `Qh`/`wb` skinned-mesh foot extraction,
 * `Tf` tilted sole projection, `c4` fit clamp, `C2` (= exported `W1`), `Xn` (= exported
 * `rn`), `kb` (= exported `Dp`).
 *
 * Pure TS + Math; only touches three objects passed in (bones/skinned mesh/Vector3).
 */
// branch-justification: ①`printMode`（auto/shoe/bare）与材质/骨骼名正则（barefoot/shoe/skin）是
//   vendor 冻结的输入契约，必须字面量才能与 shoe-rn / MMD 采样结果逐字段对齐；②配置化会把
//   鞋形压力图口径变成第二套配置源。
const PI = Math.PI;
const on = 40;
const Co = 80;
const ws = 40;
const r5 = 80;
const Gc = 24;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const Wh = (v: number): number => Math.min(1, Math.max(0, v));

export interface SoleShape {
  low: number;
  right: number;
  forward: number;
  width: number;
  length: number;
  yaw: number;
  rows: number[][];
  pressure: any;
}

export interface ShoeShape {
  x: number;
  z: number;
  width: number;
  length: number;
  yaw: number;
  rows: number[][];
  pressure: any;
}

export interface ShoeStateLike {
  h: number;
  yaw: number;
  last: number;
  twist?: number;
  tilt?: number;
  maxHeight?: number;
  shoeAngles?: number[];
  shoeShapes?: any;
  printMode?: string;
  shoeFit?: { scale: number; x: number; y: number; z: number };
  limitedHeight?: boolean;
}

export interface ActorLike {
  soleShapes?: SoleShape[];
  printMode?: string;
  fit?: { scale: number; x: number; y: number; z: number };
  legs?: Array<{ plantYaw?: number; foot?: any; ankle?: any }>;
}

interface PressureMap {
  data: Uint8Array;
  bare: boolean;
  side: number;
}

const mb: number[][] = [
  [0.327, 0.073, 0.135, 0.069],
  [0.073, 0.075, 0.096, 0.054],
  [-0.129, 0.092, 0.082, 0.046],
  [-0.305, 0.12, 0.073, 0.042],
  [-0.437, 0.16, 0.054, 0.035],
];
const qc = new WeakMap<object, PressureMap>();
const Oc = new WeakMap<object, PressureMap>();

function pb(sole: SoleShape, side: number): PressureMap {
  const t = new Uint8Array(on * Co);
  for (let s = 0; s < Co; s += 1) {
    const [n, o] = sole.rows[Math.floor((s * sole.rows.length) / Co)];
    if (!(o <= n)) {
      for (let a = 0; a < on; a += 1) {
        const r = ((a + 0.5) / on - 0.5 - n) / (o - n);
        if (r <= 0 || r >= 1) continue;
        const l = Math.abs(r - 0.5);
        const c = (s + (s > 46 ? -1 : 1) * l * 7 + 8) % 7;
        t[s * on + a] = l < 0.035 || c < 1.4 ? 84 : l > 0.44 ? 178 : 239;
      }
    }
  }
  return { data: t, bare: false, side };
}

function gb(sole: SoleShape, side: number): PressureMap {
  const t = new Uint8Array(on * Co);
  const s = side === 0 ? 1 : -1;
  for (let n = 0; n < Co; n += 1) {
    const o = (n + 0.5) / Co;
    const [a, r] = sole.rows[Math.floor(o * sole.rows.length)];
    const l = ((r + a) * 0.5) * s;
    for (let c = 0; c < on; c += 1) {
      const d = ((c + 0.5) / on - 0.5) * s;
      const h = (y: number, b: number, w: number, x: number, v = 0): number => {
        const M = ((d - y) / w) ** 2 + ((o - b + v * (d - y)) / x) ** 2;
        return Wh((1 - M) * 2.6) * (0.99 - 0.31 * Wh(M));
      };
      let f = 0;
      if (o < 0.21) for (const y of mb) f = Math.max(f, h(y[0], y[1], y[2], y[3], y[4] ?? 0));
      const u = h(0.45 * l, 0.823, 0.313, 0.176);
      const p = h(0.36 * l, 0.312, 0.491, 0.147, 0.084);
      const m = h(-0.241 + 0.38 * l, 0.529, 0.19, 0.244, 0.41);
      const g = h(-0.097, 0.464, 0.297, 0.201, 0.11);
      f = Math.max(f, p, u, 0.65 * m, 0.33 * g);
      t[n * on + c] = Math.round(f * 255);
    }
  }
  return { data: t, bare: true, side };
}

/** Vendor `l4`: per-sole pressure map selection by printMode. */
export function l4(sole: SoleShape | null | undefined, side: number, mode = "auto"): PressureMap | null {
  if (!sole) return null;
  const s = sole.pressure;
  if (mode === "shoe") {
    if (!Oc.has(sole as unknown as object)) Oc.set(sole as unknown as object, pb(sole, side));
    return Oc.get(sole as unknown as object)!;
  }
  if (mode !== "bare") return (s ?? null) as PressureMap | null;
  if (!qc.has(sole as unknown as object)) qc.set(sole as unknown as object, gb(sole, side));
  return qc.get(sole as unknown as object)!;
}

/** Vendor `c4`: clamp fit scale into [30/h, maxHeight/h]. */
function c4(i: any, e: number, t = 60): any {
  if (!i) return i;
  const s = clamp(i.scale, 30 / e, t / e);
  return s === i.scale ? i : { ...i, scale: s };
}

type Vec3Like = { x: number; y: number; z: number };
type XZLike = { x: number; z: number; y?: number };

/** Vendor `Xh`: slice triangle soup with a horizontal plane into point loops. */
function Xh(i: Vec3Like[], e: number): XZLike[][] {
  const t: XZLike[][] = [];
  for (let s = 0; s < i.length; s += 3) {
    let n = i[s + 2];
    const o: XZLike[] = [];
    for (let a = 0; a < 3; a += 1) {
      const r = i[s + a];
      if ((n.y <= e) !== (r.y <= e)) {
        const l = (e - n.y) / (r.y - n.y);
        o.push({ x: n.x + (r.x - n.x) * l, z: n.z + (r.z - n.z) * l });
      }
      if (r.y <= e) o.push(r);
      n = r;
    }
    if (o.length >= 3) t.push(o);
  }
  return t;
}

/** Vendor `Uc`: axis-aligned bounds of points in a rotated frame. */
function Uc(i: XZLike[], e: number): { right: number; forward: number; width: number; length: number; yaw: number } {
  const t = Math.cos(e);
  const s = Math.sin(e);
  let n = 1 / 0;
  let o = -1 / 0;
  let a = 1 / 0;
  let r = -1 / 0;
  for (const f of i) {
    const u = t * f.x + s * f.z;
    const p = t * f.z - s * f.x;
    n = Math.min(n, u);
    o = Math.max(o, u);
    a = Math.min(a, p);
    r = Math.max(r, p);
  }
  const l = o - n;
  const c = r - a;
  const d = (o + n) * 0.5;
  const h = (r + a) * 0.5;
  return { right: t * d - s * h, forward: t * h + s * d, width: l, length: c, yaw: e };
}

/** Vendor `Yh`: connected-component blob presence test in pressure mask. */
function Yh(i: Uint8Array, e: number): boolean {
  const t = new Uint8Array(ws * 28);
  const s: number[] = [];
  let n = 0;
  for (let o = 0; o < t.length; o += 1) {
    if (t[o] || i[o] < e) continue;
    s.push(o);
    t[o] = 1;
    let a = ws;
    let r = 0;
    let l = r5;
    let c = 0;
    let d = 0;
    while (s.length) {
      const u = s.pop()!;
      const p = u % ws;
      const m = Math.floor(u / ws);
      a = Math.min(a, p);
      r = Math.max(r, p);
      l = Math.min(l, m);
      c = Math.max(c, m);
      d += 1;
      for (const g of [u - ws, u + ws, p ? u - 1 : -1, p < ws - 1 ? u + 1 : -1]) {
        if (g < 0 || g >= t.length || t[g] || i[g] < e) continue;
        t[g] = 1;
        s.push(g);
      }
    }
    const h = r - a + 1;
    const f = c - l + 1;
    if (c < 27 && l < 16 && h >= 3 && f >= 3 && h <= 16 && f <= 18 && d >= 10 && d >= 0.38 * h * f && h <= 2 * f && f <= 2.5 * h && ++n >= 2) {
      return true;
    }
  }
  return false;
}

/** Vendor `xb`: rasterize pressure mask from foot triangles + hint ids. */
function xb(i: Vec3Like[], e: number[], side: number, sole: SoleShape, n: number): PressureMap {
  const { width: o, length: a, right: r, forward: l, yaw: c, low: d } = sole;
  const h = Math.cos(c);
  const f = Math.sin(c);
  const u = 2 * ws;
  const p = 2 * r5;
  const m = new Float64Array(u * p).fill(1 / 0);
  const g = new Int8Array(u * p);
  const y = (T: Vec3Like) => ((h * (T.x - r) + f * (T.z - l)) / o + 0.5) * u - 0.5;
  const b = (T: Vec3Like) => (0.5 - (h * (T.z - l) - f * (T.x - r)) / a) * p - 0.5;
  for (let T = 0; T < i.length; T += 3) {
    const I = i[T];
    const E = i[T + 1];
    const L = i[T + 2];
    if (Math.min(I.y, E.y, L.y) >= n) continue;
    const B = y(I);
    const S = b(I);
    const P = y(E);
    const N = b(E);
    const j = y(L);
    const q = b(L);
    const R = Math.max(0, Math.ceil(Math.min(B, P, j)));
    const H = Math.min(u - 1, Math.floor(Math.max(B, P, j)));
    const O = Math.max(0, Math.ceil(Math.min(S, N, q)));
    const D = Math.min(p - 1, Math.floor(Math.max(S, N, q)));
    const V = (P - B) * (q - S) - (j - B) * (N - S);
    if (!(Math.abs(V) < 1e-10)) {
      for (let K = O; K <= D; K += 1) {
        for (let U = R; U <= H; U += 1) {
          const Q = ((U - B) * (q - S) - (K - S) * (j - B)) / V;
          const Y = ((K - S) * (P - B) - (U - B) * (N - S)) / V;
          if (Q < -1e-7 || Y < -1e-7 || Q + Y > 1.0000001) continue;
          const _ = I.y + Q * (E.y - I.y) + Y * (L.y - I.y);
          const G = K * u + U;
          if (_ >= n || _ >= m[G]) continue;
          m[G] = _;
          g[G] = e[T / 3];
        }
      }
    }
  }
  const w = new Uint8Array(ws * r5);
  let x = 0;
  let v = 0;
  let M = 0;
  let C = 0;
  let z = 0;
  let k = 0;
  for (let T = 0; T < w.length; T += 1) {
    const I = 2 * (T % ws) + 2 * u * Math.floor(T / ws);
    let E = 0;
    for (const L of [I, I + 1, I + u, I + u + 1]) {
      if (!Number.isFinite(m[L])) continue;
      const B = Math.max(0, (m[L] - d) / (n - d));
      const S = 1 - B * B * (3 - 2 * B);
      E += S;
      if (S > 0.98) k += S;
      if (g[L] === 2) C += S;
      if (g[L] === 1) M += S;
      if (g[L] < 0) z += S;
    }
    v += E;
    w[T] = Math.round((E * 255) / 4);
    x = Math.max(x, w[T]);
  }
  if (x > 0 && x < 255) for (let T = 0; T < w.length; T += 1) w[T] = Math.round((255 * w[T]) / x);
  const A = z < 0.25 * v && (C > 0.4 * v || (M > 0.45 * v && k < 0.7 * v) || Yh(w, 54) || Yh(w, 220));
  return { data: w, bare: A, side };
}

/** Vendor `vb`: build a soleShape from one foot's triangle points. */
function vb({ points: i, hints: e }: { points: Vec3Like[]; hints: number[] }, t: number): SoleShape | null {
  if (!i.length) return null;
  let s = 1 / 0;
  for (const v of i) s = Math.min(s, v.y);
  if (!Number.isFinite(s)) return null;
  const n = [...new Set(Xh(i, s + 0.017).flat())];
  let o = 1 / 0;
  let a = 0;
  for (let v = -36; v <= 36; v += 1) {
    const M = (v * PI) / 180;
    const C = Uc(n, M);
    const z = C.width * C.length * (1 + 0.05 * M * M);
    if (z < o) {
      o = z;
      a = M;
    }
  }
  const r = Math.cos(a);
  const l = Math.sin(a);
  const c = Uc(n, a);
  const d = c.forward * r - c.right * l;
  let h = 1 / 0;
  let f = 1 / 0;
  for (const v of i) {
    const M = v.z * r - v.x * l - d;
    if (M < -0.28 * c.length) h = Math.min(h, v.y);
    if (M > 0.18 * c.length) f = Math.min(f, v.y);
  }
  const u = Math.min(s + 0.015, Math.max(h, f, s) + 0.0055);
  const p = Xh(i, u);
  const m = Uc(p.flat(), a) as SoleShape;
  m.low = s;
  const { width: g, length: y, right: b, forward: w } = m;
  if (!(g > 0.012 && g < 0.11 && y > 0.045 && y < 0.22 && y > g)) return null;
  const x = Array.from({ length: Gc }, () => [1 / 0, -1 / 0]);
  for (const v of p) {
    let M = v[v.length - 1];
    for (const C of v) {
      const z = ((M.x - b) * r + (M.z - w) * l) / g;
      const k = ((C.x - b) * r + (C.z - w) * l) / g;
      const A = (0.5 - ((M.z - w) * r - (M.x - b) * l) / y) * Gc;
      const T = (0.5 - ((C.z - w) * r - (C.x - b) * l) / y) * Gc;
      for (let I = Math.ceil(Math.min(A, T) - 0.5); I + 0.5 < Math.max(A, T); I += 1) {
        const E = z + ((k - z) * (I + 0.5 - A)) / (T - A);
        const L = x[I];
        L[0] = Math.min(L[0], E);
        L[1] = Math.max(L[1], E);
      }
      M = C;
    }
  }
  m.rows = x.map(([v, M]) => (M > v ? [Math.max(-0.5, v), Math.min(0.5, M)] : [0, 0]));
  if (!m.rows.some(([v, M]) => M > v)) return null;
  m.pressure = xb(i, e, t, m, u);
  return m;
}

function Qh(i: string): number {
  return /bare[ _-]?f(oot|eet)|sock|stocking|tights|pantyhose|素足|裸足|赤足|赤脚|光脚|靴下|袜|襪|タイツ|ストッキング|양말|맨발/i.test(i)
    ? 2
    : /shoe|boot|sneaker|heel|sandal|slipper|loafer|trainer|footwear|outsole|靴|鞋|シューズ|ブーツ|ヒール|サンダル|신발|구두/i.test(i)
      ? -1
      : /skin|body|foot|feet|肌|皮肤|身体|素体|からだ|ボディ|피부/i.test(i)
        ? 1
        : 0;
}

/** Vendor `wb`: collect skinned-mesh vertices weighted to each foot. */
function wb(
  i: any,
  e: Array<{ foot: any; ankle: any }>,
  t: Array<{ points: Vec3Like[]; hints: number[] }>,
): void {
  const { attributes: s, index: n, groups: o } = i.geometry;
  const { position: a, skinWeight: r, skinIndex: l } = s;
  if (!a || !r || !l || !i.skeleton) return;
  const c = i.skeleton.bones.map((g: any) => {
    for (let y = g; y; y = y.parent) {
      if (y === e[0].foot) return 1;
      if (y === e[1].foot) return 2;
    }
    return 0;
  });
  if (!c.some(Boolean)) return;
  const d: Array<Vec3Like | undefined> = new Array(a.count);
  const h = new Int8Array(a.count);
  const f = e[0].ankle.clone();
  const u = (g: number): number => {
    if (h[g]) return h[g];
    let y = 0;
    let b = 0;
    for (let v = 0; v < 4; v += 1) {
      const M = c[l.getComponent(g, v)];
      if (M === 1) y += r.getComponent(g, v);
      if (M === 2) b += r.getComponent(g, v);
    }
    h[g] = -1;
    if (Math.max(y, b) < 0.65) return -1;
    const w = y > b ? 0 : 1;
    const x = e[w].ankle;
    i.getVertexPosition(g, f).applyMatrix4(i.matrixWorld);
    if (f.y > x.y + 0.02 || f.distanceToSquared(x) > 0.18 ** 2) return -1;
    d[g] = { x: x.x - f.x, y: f.y, z: f.z - x.z };
    h[g] = w + 1;
    return w + 1;
  };
  const p = n ? n.count : a.count;
  const m = Array.isArray(i.material)
    ? o
    : [{ start: 0, count: p, materialIndex: 0 }];
  for (const g of m) {
    const y = Array.isArray(i.material) ? i.material[g.materialIndex] : i.material;
    if (!(y && y.visible) || y.opacity <= Math.max(0.01, y.alphaTest || 0)) continue;
    const b = Qh(i.name);
    const w = Qh(y.name) || (y.name && b === 1 ? 0 : b);
    for (let x = g.start, v = Math.min(p, g.start + g.count); x + 2 < v; x += 3) {
      const M = n ? n.getX(x) : x;
      const C = u(M);
      if (C < 1) continue;
      const z = n ? n.getX(x + 1) : x + 1;
      const k = n ? n.getX(x + 2) : x + 2;
      if (u(z) === C && u(k) === C) {
        const A = t[C - 1];
        A.points.push(d[M]!, d[z]!, d[k]!);
        A.hints.push(w);
      }
    }
  }
}

const bb = (): [null, null] => [null, null];

/** Vendor `Tf`: tilt projection of a sole shape apex. */
function Tf(i: SoleShape | null | undefined, e: number, t: number, s: number, n = 0): Vec3Like {
  const { sin: o, cos: a } = Math;
  const r = i?.yaw ?? 0;
  const l = i?.rows;
  const c = l?.findIndex(([y, b]) => b > y) ?? -1;
  const d = c < 0 ? 0 : (l![c][0] + l![c][1]) * 0.5 * i!.width;
  const h = i ? i.length * (c < 0 ? 0.5 : 0.5 - (c + 0.5) / l!.length) : 0.06;
  const f = (i?.right ?? 0) + d * a(r) - h * o(r);
  const u = (i?.forward ?? 0.035) + d * o(r) + h * a(r);
  const p = n - (i?.low ?? 0);
  const m = u * a(s) - p * o(s);
  const g = e + t;
  return {
    x: f * (a(e) - a(g)) - u * o(e) + m * o(g),
    z: f * (o(g) - o(e)) - u * a(e) + m * a(g),
    y: u * o(s) + p * (a(s) - 1),
  };
}

/** Vendor `C2` = exported `W1`: copy actor shoe fields into state `g`. */
export function C2(i: ShoeStateLike, e: ActorLike | null | undefined): void {
  i.shoeShapes = e?.soleShapes;
  i.printMode = e?.printMode;
  i.shoeFit = i.limitedHeight ? c4(e?.fit, i.h, i.maxHeight) : e?.fit;
  if (!i.shoeAngles) i.shoeAngles = [0, 0];
  for (let n = 0; n < 2; n += 1) {
    const o = e?.legs?.[n]?.plantYaw;
    i.shoeAngles[n] = o == null ? i.yaw : o - PI;
  }
}

/** Vendor `Xn` = exported `rn`: compute shoe shape for foot `e`. */
export function Xn(i: ShoeStateLike, e: number, t: number | null = null): ShoeShape | null {
  const s = (i.shoeShapes as SoleShape[] | undefined)?.[e];
  if (!s) return null;
  const n = i.shoeFit;
  const o = i.h;
  const a = n?.scale ?? 1;
  const r = e === i.last && (i.tilt ?? 0) > 0;
  const twistOff = e === i.last && i.twist ? i.twist : 0;
  const l = r ? i.yaw + (i.twist ?? 0) : t ?? (i.shoeAngles?.[e] ?? i.yaw) + twistOff;
  const c = Math.cos(l);
  const d = Math.sin(l);
  const h = Math.cos(i.yaw);
  const f = Math.sin(i.yaw);
  const u = n?.x || 0;
  const p = n?.z || 0;
  const m = r ? Tf(s, i.yaw, i.twist ?? 0, i.tilt ?? 0, s.low) : null;
  const g = r ? Math.cos(i.tilt ?? 0) : 1;
  const y = s.forward * g;
  const b = r ? s.length * Math.hypot(Math.sin(s.yaw), g * Math.cos(s.yaw)) : s.length;
  const w = r ? Math.atan2(Math.sin(s.yaw), g * Math.cos(s.yaw)) : s.yaw;
  return {
    x: ((m?.x ?? 0) + c * s.right - d * y) * o * a + (h * u - f * p) * o,
    z: ((m?.z ?? 0) - d * s.right - c * y) * o * a + (-f * u - h * p) * o,
    width: s.width * a,
    length: b * a,
    yaw: l + w,
    rows: s.rows,
    pressure: l4(s, e, i.printMode),
  };
}

/** Vendor `kb` = exported `Dp`: extract foot sole shapes from a skinned model. */
export function kb(i: any): Array<SoleShape | null> {
  if (!(i?.model) || !i.legs?.[0]?.foot || !i.legs?.[1]?.foot) return bb();
  const e = i.legs.map(({ foot: a }: any) => ({
    foot: a,
    ankle: a.position.clone().setFromMatrixPosition(a.matrixWorld),
  }));
  const t = e.map(() => ({ points: [] as Vec3Like[], hints: [] as number[] }));
  i.model.traverseVisible((a: any) => {
    if (a.isSkinnedMesh) wb(a, e, t);
  });
  return t.map(vb);
}

export const W1 = C2;
export const rn = Xn;
export const Dp = kb;
