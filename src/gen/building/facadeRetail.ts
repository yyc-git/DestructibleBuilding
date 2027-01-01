// branch-justification: ①本文件复刻 vendor Qy/Yy/Xy 的 retail kind（b/r/k/d/m/q/w/e）与 lintel
//   字面量分支，这些是冻结 oracle 的数据判别字段；②改成配置字段会偏离 vendor fixture、无法通过 GEN_FULL 对拍。
import { Vector3 } from "three";
import type { GenApi, WallPart } from "./api";
import { Fr, Ga, Hy, In, Ky, qh, Vy, t1, Wn, Zy, type Rect } from "./atlas";
import { RETAIL_COLORS, RETAIL_TABLE } from "../data/styles";
import type { Block, Item, Part } from "../types";

const Qi = Math.PI;
const bs = 15265270;
const Et = 5398648;
const Lt = 2437191;
const Bo = 16777215;

type RectItem = Item;

function addRect(i: GenApi, rect: Rect, ...args: Parameters<GenApi["add"]>): RectItem {
  const item = i.add(...args);
  if (!item) throw new Error("addRect: skipped owner");
  item.rect = rect;
  return item;
}

/** Vendor `Wy` (split@262159 L1236): retail kind "b" cylindrical corner drum + banner. */
export function Wy(i: GenApi, e: Block, t: WallPart, s: number, n: number): void {
  const o = e.x + 5.18;
  const a = e.z + 5.18;
  const r = (n * Qi) / 4;
  const l = t.f;
  const c = l >= 4 && l <= 6;
  const d = (u: number, p: number, m: number, g: number): Item | null =>
    i.add("jpDrum", u, o, s + p, a, g, m, g, t, r);
  const h = (u: number, p: number, m: number, g: number, y: number, b: number): Item | null => {
    const w = r + (b * Qi) / 4;
    return i.add("trim", y, o + Math.sin(w) * u, s + p, a + Math.cos(w) * u, g, m, 0.065, t, w);
  };
  if (d(l < 1 ? 2242642 : bs, 1.8, 3.6, 5.65), d(Et, 0.032, 0.064, 5.68), c) {
    addRect(i, t1[0], "jpRibbon", Bo, o, s + 1.8, a, 5.72, 3.601, 5.72, t, r);
    if (l === 4 || l === 6) d(Lt, l === 4 ? 0.07 : 3.53, 0.14, 5.78);
  } else {
    for (let u = 1; u < 4; u += 1) d(10596035, u * 0.9, 0.026, 5.673);
    for (let u = 0; u < 5; u += 1) h(5.665, 1.8, 3.6, 0.032, 10069952, u / 5);
    if (l < 1) {
      d(Lt, 2.96, 0.67, 5.77);
      d(16764805, 2.65, 0.048, 5.8);
      for (let u = 0; u < 2; u += 1) {
        const p = r + ((0.26 + 0.48 * u) * Qi) / 4;
        const m = (g: string, y: number, b: number, w: number, x: number, v: number): Item | null =>
          i.add(g, y, o + Math.sin(p) * b, s + 1.34, a + Math.cos(p) * b, w, x, v, t, p);
        m("trim", Lt, 5.66, 1.23, 2.15, 0.21);
        addRect(i, In[[1, 5, 4, 7][n * 2 + u]], "jpBanner", Bo, o + Math.sin(p) * 5.79, s + 1.34, a + Math.cos(p) * 5.79, 1.08, 2, 0.01, t, p);
      }
      for (const u of [2.61, 3.51]) d(Et, u, 0.091, 6.11);
      for (let u = 0; u < 6; u += 1) {
        const p = r + ((u + 0.5) * Qi) / 24;
        const y = 6.11;
        const b = 1.19;
        i.add(
          "trim",
          Et,
          o + Math.sin(p) * y,
          s + 3.07,
          a + Math.cos(p) * y,
          0.073,
          b,
          0.081,
          t,
          p + Qi / 2,
          u % 2 ? 0.737 : -0.737,
        );
        i.add("trim", Lt, o + Math.sin(p) * 5.9, s + 2.61, a + Math.cos(p) * 5.9, 0.79, 0.067, 0.43, t, p);
        if (u % 2) i.add("light", 16770477, o + Math.sin(p) * 5.95, s + 2.56, a + Math.cos(p) * 5.95, 0.22, 0.04, 0.18, t, p);
      }
    } else if (l < 4) {
      const u = r + ((n ? 0.145 : 0.855) * Qi) / 4;
      i.add("trim", Lt, o + Math.sin(u) * 5.67, s + 1.93, a + Math.cos(u) * 5.67, 1.32, 1.1, 0.11, t, u);
      i.add("pane", 4416135, o + Math.sin(u) * 5.74, s + 1.93, a + Math.cos(u) * 5.74, 1.14, 0.92, 1, t, u);
    }
  }
  const f = !n;
  i.add("trim", l ? 12438754 : Lt, o + (f ? 0 : 4.7), s + 1.8, a + (f ? 4.7 : 0), f ? 0.21 : 2, 3.6, f ? 2 : 0.21, t);
  h(5.72, 1.8, 3.6, 0.14, Et, n);
  (t as Part).curve = { x: o, z: a, r: 5.65 };
  t.x = o + (f ? 2 : 4.61);
  t.z = a + (f ? 4.61 : 2);
  t.w = f ? 4 : 2.16;
  t.d = f ? 2.16 : 4;
  t.box.setFromCenterAndSize(new Vector3(t.x, t.y, t.z), new Vector3(t.w, t.h, t.d));
}

/**
 * Vendor `Qy` (split@268885 L1237): retail facade generator (kinds b/r/k/d/m/q/w/e).
 * `s` horizontal, `n` side, `o` segment 0..5, `a` floor slab top.
 */
export function Qy(
  i: GenApi,
  e: Block,
  t: WallPart,
  s: boolean,
  n: number,
  o: number,
  a: number,
): void {
  const { kind: r, floors: l, variant: c = 0 } = e;
  const d = t.f;
  const h = s ? (n === 1 ? 0 : Qi) : (n * Qi) / 2;
  const f = s ? n : -n;
  const u = f > 0 ? o : 5 - o;
  const [p, m, g, y, b] = RETAIL_TABLE[r ?? ""];
  const w = (
    H: string,
    O: number,
    D: number,
    V: number,
    K: number,
    U: number,
    Q: number,
    Y = 0,
  ): Item | null => i.add(H, O, t.x + (s ? f * D : n * Y), a + V, t.z + (s ? n * Y : f * D), K, U, Q, t, h);
  const x = (H: string, O: Rect, D: number, V: number, K: number, U: number, Q: number): RectItem =>
    addRect(i, O, H, Bo, t.x + (s ? f * D : n * Q), a + V, t.z + (s ? n * Q : f * D), K, U, 1, t, h);
  const v = r === "b";
  const M = r === "r";
  const C = r === "d";
  const z = r === "q";
  const k = r === "w";
  const A = s ? n === 1 : n === -1;
  const T = v ? n > 0 : A;
  const I = l > 4;
  if (v && T && o === 5) {
    w("wall", bs, 0, 1.8, 3, 3.6, 0.28);
    Wy(i, e, t, a, s ? 0 : 1);
    return;
  }
  const E = u === 0 || u === 5;
  const L = M ? u === 0 || u === 3 : C ? u === 4 || u === 5 : k ? u % 3 === 0 : E;
  const B = t.kind === "lintel";
  const S = (M && u < 3) || (v && T) || (r === "e" && u > 0 && u < 5);
  const P = M ? u === 0 || u === 5 : C ? u === 5 : v && T ? false : E && (!k || !A);
  const N = S ? Et : Lt;
  const j = d ? (S ? 0.16 : z ? 0.56 : 0.8) : 0.23;
  const q = d ? (S ? 3.39 : k ? 2.84 : 3.06) : 2.69;
  if (B) {
    w("trim", Lt, 0, 3.14, 3, 0.91, 0.39);
    w("trim", bs, u === 2 ? -1.44 : 1.44, 1.34, 0.13, 2.68, 0.38);
    w("light", 16769460, 0, 2.65, 2.86, 0.055, 0.17, 0.06);
  } else if (P && d) {
    w("tile", C ? g : M ? y : g, 0, 1.8, 3, 3.6, 0.41);
    w("trim", Et, 0, 0.025, 3, 0.05, 0.45);
  } else {
    const H = S ? N : g;
    w("wall", H, 0, j / 2, 3, j, 0.4);
    w("wall", H, 0, (q + 3.6) / 2, 3, 3.6 - q, 0.4);
    w("pane", 4356283, 0, (j + q) / 2, 3, q - j, 1, -0.065);
    w("trim", N, -1.45, 1.8, 0.1, 3.6, 0.34);
    if (!d || k || S) w("trim", S ? 9741247 : N, 0, (j + q) / 2, 0.077, q - j, 0.19, 0.011);
    if (d && !S) w("trim", k ? y : bs, 0, j + 0.014, 3, 0.12, 0.59, 0.04);
  }
  if (!d) {
    const H = s ? p : m;
    const O = M ? y : C ? g : (RETAIL_COLORS[H] ?? y);
    if (!B) {
      w("trim", O, 0, 3.11, 3, 0.91, 0.68, 0.17);
      w("trim", bs, 0, 3.54, 3, 0.089, 0.89, 0.3);
      w("light", 16770734, 0, 2.69, 3, 0.052, 0.075, 0.55);
      if (!s && u >= 2 && u <= 3) x("jpType", Wn(Fr[H] ?? Fr[p], u - 2, 0, 2, 1), 0, 3.11, 3, 0.88, 0.526);
      if ((u === 1 || u === 4) && !v) {
        for (const D of [-1, 1]) {
          w("trim", Lt, D * 0.73, 1.46, 1.04, 1.79, 0.083, 0.14);
          x("jpBanner", In[(b + (D > 0 ? 1 : 0) + (s ? 0 : 4) + (u === 1 ? 0 : 2)) % 8], D * 0.73, 1.46, 0.96, 1.68, 0.192);
        }
      } else if (E) {
        w("trim", g, 0, 1.32, 1.56, 2.64, 0.48);
        if (u === 5) x("jpType", I ? Vy : qh, 0, 1.57, 1.42, 1.01, 0.25);
        else x("jpScreen", t1[(c + (s ? 2 : 0)) % 4], 0, 1.47, 1.36, 1.43, 0.25);
      }
      if (!v && (M || z || r === "m") && s && u > 0 && u < 5) {
        i.add("trim", z ? 11481131 : O, t.x, a + 2.67, t.z + n * 0.76, 3, 0.09, 1.03, t, h, 0.28);
        w("trim", z ? 11481131 : O, 0, 2.46, 3, 0.18, 0.06, 1.24);
        w("trim", bs, 0, 2.42, 3, 0.031, 0.07, 1.24);
      }
    }
    return;
  }
  if (L) {
    const H = M ? 0.76 : C ? 0.23 : k ? 0.5 : 0.29;
    w("trim", y, u === 5 ? 1.5 - H / 2 : -1.5 + H / 2, 1.8, H, 3.6, M ? 0.79 : 0.55, 0.11);
  }
  if (d === l - 1) {
    w("trim", M || z ? y : g, 0, 3.45, 3, 0.3, 0.87, 0.12);
    w("trim", Et, 0, 3.59, 3, 0.08, 0.97, 0.12);
  } else if ((r === "k" || r === "m" || C) && !E) {
    w("trim", y, 0, 3.53, 3, 0.145, 0.64, 0.13);
  }
  if (!k && u === (v && s ? 0 : 5) && (!T || z || v) && d <= Math.min(4, l - 1)) {
    const H = Ga[d <= 2 ? (s ? m : p + c) % 16 : (p + m + 3) % 16];
    const O = t.x + (s ? 0 : n * 1.28);
    const D = t.z + (s ? n * 1.28 : 0);
    w("trim", Et, 0, 1.78, 0.13, 0.14, 1.39, 0.85);
    w("trim", Lt, 0, 1.8, 0.26, 3.58, 1.31, 1.28);
    for (const V of [-1, 1]) {
      const K = h + (V * Qi) / 2;
      addRect(i, Wn(H, 0, (d - 1) % 2, 1, d === l - 1 && d % 2 === 1 ? 1 : 2), "jpType", Bo, O + Math.sin(K) * 0.14, a + 1.8, D + Math.cos(K) * 0.14, 1.2, 3.53, 1, t, K);
    }
  }
  if (v && T) {
    if (o === 0 || o === 3) w("trim", bs, 0, 1.8, 1.33, 3.6, 1.17, 0.38);
    if (d >= 8) w("tile", bs, 0, 1.8, 3, 3.6, 1.38, 0.29);
    if (o === 1 && d >= 3 && d < 6) {
      w("trim", Et, 0, 1.8, 2.81, 3.6, 0.21, 0.28);
      x("jpBanner", Wn(In[s ? 4 : 1], 0, d - 3, 1, 3), 0, 1.8, 2.67, 3.6, 0.4);
    }
    return;
  }
  const R = (
    H: string,
    O: Rect | number,
    D: number,
    V: number,
    K: number,
    U: number,
    Q: number,
    Y?: number,
  ): void => {
    if (d < D || d >= D + V || u < K || u >= K + U) return;
    const _ = 3.6 - 0.22 * (Number(d === D) + Number(d === D + V - 1));
    const G = 1.8 + 0.11 * (Number(d === D) - Number(d === D + V - 1));
    const J = Y ?? 3;
    w("trim", Lt, 0, G, J, _, 0.2, Q - 0.12);
    x(H, Wn(O as Rect, u - K, d - D, U, V), 0, G, J, _, Q);
    if (d === D || d === D + V - 1) w("trim", Et, 0, d === D ? 0.2 : 3.4, J, 0.1, 0.32, Q - 0.06);
    for (const ee of [-1, 1]) {
      if (u === (ee < 0 ? K : K + U - 1)) w("trim", Et, ee * (J / 2 - 0.045), G, 0.09, _, 0.27, Q - 0.095);
    }
  };
  if (T || z) {
    const H = Math.min(4, l - 1);
    const O = l - H;
    if (M) {
      R("jpBanner", In[s ? 0 : 7], Math.max(1, l - 5), Math.min(5, l - 1), 1, 1, 0.54, 2.88);
      R("jpType", Ga[s ? 1 : 6], l - H, H, 5, 1, 0.57, 2.41);
    } else if (C) {
      R("jpType", Ga[3], 1, H, 5, 1, 0.59, 2.91);
      R("jpBanner", In[3], O, H, 0, 1, 0.57, 2.54);
    } else if (k) {
      R("jpBanner", In[5], O, H, 4, 1, 0.62, 2.89);
    } else if (z) {
      R("jpBanner", In[s ? 6 : 3], 1, 4, 0, 1, 0.64, 2.67);
      R("jpType", Ga[s ? 13 : 9], 1, 3, 5, 1, 0.6, 1.92);
    } else {
      R("jpBanner", In[b], O, H, 0, 1, 0.57, 2.76);
      if (I) R("jpType", Ga[m], 1, H, 5, 1, 0.58, 1.74);
      const D = Math.min(3, l - 1);
      const V = r === "k" ? 2 : r === "e" ? 3 : 1;
      if (!s && r === "m") R("jpType", Zy, 1, 1, 1, 3, 0.47);
      else if ((!s && r === "k") || (s && r === "m" && l > 4)) R("jpType", Fr[p], l - 1, 1, 1, 3, 0.47);
      else R("jpScreen", t1[s ? V : (V + 1) % 4], l - D, D, 1, 3, 0.47);
    }
    if (d === 1 && I && u >= 1 && u <= 3 && !M && !k && !z && !C && !(r === "m" && !s)) {
      R("jpType", r === "k" ? qh : Fr[p], 1, 1, 1, 3, 0.61);
    }
    if ((d === 1 || (z && d === 3)) && (M || z || C) && u >= 2 && u <= 3) {
      w("trim", Lt, 0, 1.83, 2.76, 1.76, 0.12, 0.2);
      x("jpScreen", t1[(u + b + d) % 4], 0, 1.83, 2.64, 1.65, 0.27);
    }
  } else {
    if (!k && (n > 0) === s) R("jpBanner", In[(b + c + 2) % 8], 1, Math.min(3, l - 1), 5, 1, 0.62, 2.38);
    if (!k && u === 0) R("jpType", Ga[m], 1, Math.min(3, l - 1), 0, 1, 0.64, 1.66);
  }
}

/** Vendor `Xy` (split@268885 L1238): retail sign items + side prop parts. */
export function Xy(i: GenApi, e: Block, t: WallPart, s: number): void {
  const [n] = RETAIL_TABLE[e.kind ?? ""];
  const { x: o, y: a, z: r } = t;
  i.add("trim", RETAIL_COLORS[n], o, a + 0.14, r + s * 0.22, 6, 0.98, 1.07, t);
  addRect(i, Fr[n], "jpType", Bo, o, a + 0.14, r + s * 0.77, 5.9, 0.94, 1, t, s > 0 ? 0 : Qi);
  i.add("light", 16768940, o, a - 0.37, r + s * 0.64, 5.8, 0.05, 0.087, t);
  if (s > 0 && ["r", "k", "e", "q"].includes(e.kind ?? "")) {
    for (let l = 0; l < 2; l += 1) {
      const c = o - 6.87 + l * 1.31;
      const d = e.z + 9.52;
      const h = i.part(e, 0, "prop", c, 1.155, d, 1.24, 2.02, 0.8);
      i.add("trim", l ? 13507373 : 2181574, c, h.y, d, 1.24, 2.02, 0.8, h);
      addRect(i, Ky[l], "jpType", Bo, c, h.y, d + 0.415, 1.23, 2, 1, h);
    }
  }
}

/** Vendor `Yy` (split@268885 L1239): retail roof generator. */
export function Yy(i: GenApi, e: Block, t: number, s: number): void {
  const { x: n, z: o, kind: a } = e;
  const [, , r, l, , c] = RETAIL_TABLE[a ?? ""];
  const d = (
    u: number,
    p: number,
    m: number,
    g: number,
    y: number,
    b: number,
  ): Part => i.part(e, t, "roof", n + u, s + p, o + m, g, y, b) as Part;
  for (const u of [-1, 1]) {
    for (const p of [true, false]) {
      const m = d(p ? 0 : 8.86 * u, 0.32, p ? u * 8.86 : 0, p ? 18 : 0.27, 0.64, p ? 0.27 : 18);
      i.add("wall", r, m.x, m.y, m.z, m.w, 0.64, m.d, m);
      i.add("trim", l, m.x, s + 0.65, m.z, m.w + 0.06, 0.09, m.d + 0.06, m);
    }
  }
  if (a === "b") {
    const u = d(4.5, 2.49, 4.5, 8.9, 4.98, 8.9);
    const p = n + 5.18;
    const m = o + 5.18;
    i.add("jpCap", bs, p, s + 2.49, m, 5.65, 4.98, 5.65, u);
    for (let g = 0; g < 2; g += 1) {
      addRect(i, Wn(Hy, g, 0, 2, 1), "jpLogo", Bo, p, s + 2.49, m, 5.72, 4.8, 5.72, u, (g * Qi) / 4);
    }
    for (const g of [0, 4.96]) i.add("jpCap", Et, p, s + g, m, 5.77, 0.14, 5.77, u);
  }
  const h = d(-1, 1.43, -4.5, 5.2, 2.86, 4.5);
  i.add("concrete", bs, h.x, h.y, h.z, 5.2, 2.86, 4.5, h);
  i.add("trim", l, h.x, s + 2.91, h.z, 5.42, 0.17, 4.79, h);
  i.add("trim", Lt, h.x, s + 1.06, h.z + 2.26, 1.34, 2.12, 0.09, h);
  for (let u2 = 0; u2 < 2; u2 += 1) {
    const p2 = d(4 + 2.7 * u2, 0.62, -4, 2, 1.24, 3);
    i.add("trim", 11385545, p2.x, p2.y, p2.z, 2, 1.24, 3, p2);
    for (let m2 = 0; m2 < 2; m2 += 1) {
      i.add("pole", Et, p2.x, s + 1.25, p2.z - 0.72 + m2 * 1.44, 0.66, 0.12, 0.66, p2);
      i.add("pole", Lt, p2.x, s + 1.32, p2.z - 0.72 + m2 * 1.44, 0.53, 0.05, 0.53, p2);
    }
  }
  if (a === "d" || a === "q" || a === "w") {
    const u2 = d(-3.7, 1.95, 4, 3.2, 3.9, 3.2);
    for (const p2 of [-1, 1]) {
      for (const m2 of [-1, 1]) {
        i.add("trim", Lt, u2.x + 1.34 * p2, s + 0.61, u2.z + 1.34 * m2, 0.15, 1.22, 0.15, u2);
      }
    }
    i.add("trim", Et, u2.x, s + 1.15, u2.z, 3.24, 0.2, 3.24, u2);
    i.add("pole", bs, u2.x, s + 2.51, u2.z, 1.59, 2.52, 1.59, u2);
    for (const p2 of [1.39, 2.47, 3.67]) i.add("pole", l, u2.x, s + p2, u2.z, 1.63, 0.08, 1.63, u2);
    i.add("pole", Et, u2.x, s + 3.84, u2.z, 0.54, 0.14, 0.54, u2);
  }
  if (c < 0) return;
  const f = d(0, 4.1, 6.6, 10, 8.2, 2.4);
  for (let u2 = -2; u2 <= 2; u2 += 1) {
    i.add("trim", Et, n + u2 * 2.3, s + 4, o + 7, 0.14, 8, 0.16, f);
    i.add("trim", Et, n + u2 * 2.3, s + 2.63, o + 6.1, 0.17, 5.67, 0.14, f, 0, 0.41);
    i.add("trim", Lt, n + u2 * 2.3, s + 8.18, o + 7.58, 0.11, 0.115, 1.39, f);
    i.add("light", 16772046, n + u2 * 2.3, s + 8.12, o + 8.21, 0.56, 0.17, 0.34, f, 0, -0.42);
  }
  i.add("trim", Lt, f.x, s + 4.67, o + 7.23, 9.87, 6.97, 0.38, f);
  addRect(i, t1[c], "jpScreen", Bo, f.x, s + 4.67, o + 7.45, 9.62, 6.76, 1, f);
}
