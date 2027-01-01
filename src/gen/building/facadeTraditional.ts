// branch-justification: ①本文件复刻 vendor ay/ry/ly/cy/oy 的 kind（h/t/s 等）与 lintel 字面量分支，
//   这些是冻结 oracle 的 part kind 数据契约；②改成配置字段会偏离 vendor fixture、无法通过 GEN_FULL 对拍。
import type { GenApi, WallPart } from "./api";
import type { Block, Part } from "../types";

const Zl = 14041381;
const Fn = 3417398;
const Gr = 16761684;
const x1 = 7419439;
const s4 = [2380400, 11545909, 1143147, 7421808];
const t5 = [16776191, 13563890, 16771015, 14800622];
const b2 = 16770494;
const w2 = [3491941, 11884608, 4682348, 5391441];
const ty = [16773844, 14474720, 14992546, 13754331];

/** Vendor `ay` (split@242754 L1159): traditional facade generator. */
export function ay(
  i: GenApi,
  e: Block,
  t: WallPart,
  s: boolean,
  n: number,
  o: number,
  a: number,
): void {
  const r = s ? (n > 0 ? 0 : Math.PI) : (n * Math.PI) / 2;
  function l(u: string, p: number, m: number, g: number, y: number, b: number, w: number, x: number): void {
    i.add(u, p, t.x + (s ? m : n * y), a + g, t.z + (s ? n * y : m), b, w, x, t, r);
  }
  const c = o === 0 || o === 5;
  const d = e.floors === 6;
  const h = d || e.variant === 1 ? Zl : x1;
  if (t.kind === "lintel") {
    l("trim", h, 0, 3.04, 0, 3, 0.7, 0.38);
  } else {
    l("wall", d || e.variant !== 3 ? b2 : 11784908, 0, 1.8, 0, 3, 3.6, 0.27);
    l("trim", h, -1.38, 1.74, 0.06, 0.24, 3.47, 0.39);
    if (c && d) l("trim", h, 0.02, 1.88, 0.13, 0.15, 2.75, 0.22);
    else l("shoji", t5[(o + t.f + (e.variant ?? 0)) % 4], 0.09, 1.76, 0.015, 2.36, 2.23, 0.29);
    l("trim", Fn, 0, 0.36, 0.09, 3, 0.45, 0.28);
    l("trim", h, 0, 2.97, 0.14, 3, 0.19, 0.36);
  }
  const f = (s ? n : -n) * (o === 0 ? -1 : o === 5 ? 1 : 0);
  l(f < 0 ? "canopyL" : f ? "canopyR" : "canopy", t5[e.variant ?? 0], 0, 3.57, 0.05, 1, 1, d ? 1.64 : 1.13);
  if (d && t.f) {
    l("trim", Zl, 0, 0.62, 0.58, 3, 0.116, 0.14);
    for (const u of [-1.5, 0]) l("trim", Zl, u, 0.36, 0.58, 0.12, 0.67, 0.12);
  }
}

/** Vendor `ry` (split@243503 L1160): traditional sign generator. */
export function ry(i: GenApi, e: Block, t: WallPart, s: number): void {
  const { x: n, y: o, z: a } = t;
  i.add("trim", Fn, n, o + 0.07, a + s * 0.49, 6.44, 0.09, 0.095, t);
  for (let r = -2; r <= 2; r += 1) {
    const l = n + 1.04 * r;
    i.add("trim", s4[e.variant ?? 0], l, o - 0.245, a + s * 0.5, 1.01, 0.7, 0.044, t);
    i.add("trim", b2, l, o - 0.23, a + s * 0.53, 0.235, 0.235, 0.018, t, 0, 0);
  }
  for (const r of [-1, 1]) i.add("chochin", 16777215, n + 2.93 * r, o - 0.46, a + s * 0.55, 0.89, 0.94, 0.89, t);
}

/** Vendor `ly` (split@243831 L1161): traditional multi-tier roof parts + items. */
export function ly(i: GenApi, e: Block, t: number, s: number): void {
  const n = t === 6 ? 3 : t === 4 ? 2 : 1;
  const o = e.x + 1.45;
  const a = e.z;
  const r = 7.25;
  const l = n * 4.3 + 1.23;
  for (const c of [-1, 1]) {
    for (const d of [-1, 1]) {
      const h = i.part(e, t, "roof", o + (c * r) / 2, s + l / 2, a + (d * r) / 2, r, l, r) as Part;
      const f = d > 0 ? (c > 0 ? 0 : -Math.PI / 2) : c > 0 ? Math.PI / 2 : Math.PI;
      for (let u = 0; u < n; u += 1) {
        const p = s + u * 4.3;
        const m = r - u * 1.34;
        const g = m * 0.69;
        const y = o + (c * g) / 2;
        const b = a + (d * g) / 2;
        i.add("trim", Fn, y, p + 0.23, b, g, 0.46, g, h);
        i.add("trim", u || n > 1 ? Zl : x1, y, p + 1.51, b, g, 2.22, g, h);
        i.add("shoji", 16772558, o + c * g * 0.5, p + 1.48, a + d * g, g - 0.51, 1.66, 0.06, h);
        i.add("shoji", 16772558, o + c * g, p + 1.48, a + d * g * 0.5, 0.06, 1.66, g - 0.51, h);
        i.add("trim", Gr, y, p + 2.5, b, g + 0.27, 0.16, g + 0.27, h);
        i.add("trim", x1, y, p + 2.71, b, g + 0.39, 0.31, g + 0.39, h);
        i.add("hip", t5[e.variant ?? 0], o, p + 2.48, a, m, 3.05, m, h, f);
      }
      i.add("trim", Gr, o + 0.22 * c, s + l - 0.07, a + 0.22 * d, 0.44, 0.52, 0.44, h);
      if (n > 1) {
        i.add("trim", Gr, o + 0.077 * c, s + l + 1.29, a + 0.077 * d, 0.154, 2.7, 0.154, h);
        for (let u = 1; u < 5; u += 1) {
          const p = 0.51 - u * 0.065;
          i.add("trim", Gr, o + p * 0.5 * c, s + l + u * 0.42, a + p * 0.5 * d, p, 0.125, p, h);
        }
      }
    }
  }
}

/** Vendor `cy` (split@244711 L1162): traditional / kind "h" interiors (shoji walls + furniture). */
export function cy(i: GenApi, e: Block, t: number, s: number): void {
  const { x: n, z: o } = e;
  const a = i.add.bind(i);
  for (const r of [-1, 1]) {
    const l = o + r * 4.5;
    const c = n + 5.35;
    const d = i.part(e, t, "inner", n + 2.2, s + 1.66, l, 0.2, 3.31, 4.65) as Part;
    a("shoji", b2, d.x, d.y, l, 0.2, 3.31, 4.64, d);
    const h = i.part(e, t, "furniture", c, s + 0.31, l, 2.8, 0.62, 1.7) as Part;
    a("trim", x1, c, s + 0.53, l, 2.8, 0.17, 1.7, h);
    for (const u of [-1, 1]) {
      a("trim", Fn, c + u * 1.2, s + 0.23, l, 0.15, 0.47, 1.51, h);
      a("trim", s4[e.variant ?? 0], c, s + 0.12, l + u * 1.5, 1.24, 0.22, 0.95, h);
      a("pole", b2, c, s + 0.72, l + u * 0.48, 0.13, 0.21, 0.13, h);
    }
    const f = i.part(e, t, "fixture", n, s + 2.85, l, 0.67, 1, 0.67, false);
    a("chochin", 16772558, n, f.y, l, 0.85, 0.86, 0.85, f);
    a("light", 16759644, n, f.y - 0.45, l, 0.28, 0.1, 0.28, f);
  }
}

/** Vendor `oy` (split@242577 L1158): kind "h" gable roof parts + items. */
export function oy(i: GenApi, e: Block, t: number, s: number): void {
  const n = 2.8 + 0.37 * (e.variant ?? 0);
  for (let o = 0; o < 5; o += 1) {
    const a = e.x - 4.5 + o * 3;
    const r = i.part(e, t, "roof", a, s + n / 2, e.z, 3, n, 15.9) as Part;
    i.add("gable", w2[e.variant ?? 0], a, s, e.z, 3, n, 8, r);
  }
}

export { ty, w2 };
