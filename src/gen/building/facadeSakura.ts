// branch-justification: ①本文件复刻 vendor sy/ny 的 kind（h/a/c）与 lintel 字面量分支，这些是冻结
//   oracle 的数据判别字段；②改成配置字段会偏离 vendor fixture、无法通过 GEN_FULL 对拍。
import type { GenApi, WallPart } from "./api";
import type { Block } from "../types";
import { ty, w2 } from "./facadeTraditional";

export const SAKURA_SIGN_KEYS: readonly string[] = ["maru", "kawa", "onsen", "books"];
const iy = SAKURA_SIGN_KEYS;
const syColors = [1213027, 2512802, 12206387, 4348020];

/** Vendor `sy` (split@241038 L1156): sakura / traditional-map facade generator. */
export function sy(
  i: GenApi,
  e: Block,
  t: WallPart,
  s: boolean,
  n: number,
  o: number,
  a: number,
): void {
  const { kind: r, variant: l } = e;
  const c = r === "h";
  const d = r === "a";
  const h = r === "c";
  const f = s ? (n > 0 ? 0 : Math.PI) : (n * Math.PI) / 2;
  const u = c ? ty[l ?? 0] : d ? ((l ?? 0) % 2 ? 15189932 : 15066076) : h ? 16773084 : 12110807;
  const p = c ? w2[l ?? 0] : d ? 6379620 : 3887715;
  const m = (
    b: string,
    w: number,
    x: number,
    v: number,
    M: number,
    C: number,
    z: number,
    k = 0,
  ): unknown =>
    i.add(b, w, t.x + (s ? x : n * k), a + v, t.z + (s ? n * k : x), M, C, z, t, f);
  const g = t.kind === "lintel";
  const y = d && s && t.f > 0;
  if (g) {
    m("trim", p, 0, 3.12, 3, 0.89, 0.35);
  } else if (c && (o === 0 || o === 5 || (!s && (o + (l ?? 0)) % 3 === 0))) {
    m("stucco", u, 0, 1.8, 3, 3.6, 0.34);
    if (!s && t.f === 0) {
      m("trim", 15723744, 0, 0.62, 1.09, 0.88, 0.47, 0.38);
      for (let b = 0; b < 5; b += 1) m("trim", p, 0, 0.4 + b * 0.11, 0.76, 0.039, 0.05, 0.616);
    }
  } else {
    const b = h ? 0.08 : c ? 0.34 : d ? 0.18 : 0.06;
    const w = c ? 1 : y || h ? 0.22 : 0.65;
    const x = c ? 2.65 : h ? 2.78 : 3.04;
    const v = x - w;
    const M = w + v * 0.5;
    m("wall", u, 0, w / 2, 3, w, 0.32);
    m("wall", u, 0, (x + 3.6) / 2, 3, 3.6 - x, 0.32);
    for (const C of [-1, 1]) m("trim", c || d ? u : p, C * (1.5 - b / 2), M, b, v, 0.34);
    m("pane", c ? 6063258 : h ? 8632516 : d ? 6588567 : 5011096, 0, M, 3 - b * 2, v, 1, 0.04);
    m("trim", p, 0, M, 0.075, v, 0.18, 0.07);
    if (c) m("trim", p, 0, x, 2.64, 0.11, 0.54, 0.19);
    if (y) {
      m("trim", u, 0, 0.09, 3, 0.18, 1.35, 0.72);
      m("trim", (l ?? 0) % 2 ? 8823725 : 10205122, 0, 0.68, 3, 0.93, 0.12, 1.31);
      m("trim", p, 0, 1.18, 3, 0.085, 0.14, 1.31);
      m("trim", u, -1.44, 1.66, 0.12, 3.32, 1.33, 0.67);
    }
  }
  if (h) {
    m("trim", 16316910, 0, 3.13, 3, 0.85, 0.54, 0.28);
    m("trim", syColors[(l ?? 0) % 4], 0, 3.28, 3, 0.31, 0.12, 0.53);
    m("trim", (l ?? 0) % 2 ? 6408908 : 16424993, 0, 2.92, 3, 0.11, 0.12, 0.53);
  } else if (c) {
    if (t.f === 0) m("trim", w2[l ?? 0], 0, 3.39, 3, 0.185, 0.75, 0.19);
  } else {
    m("trim", p, 0, 3.48, 3, 0.205, 0.47, 0.02);
  }
}

/** Vendor `ny` (split@242334 L1157): sakura sign generator. */
export function ny(i: GenApi, e: Block, t: WallPart, s: number): void {
  const { x: n, y: o, z: a } = t;
  if (e.kind === "c") {
    i.add(iy[e.variant ?? 0], 16777215, n, o + 0.1, a + s * 0.53, 5.25, 1, 0.16, t, s < 0 ? Math.PI : 0);
  } else {
    i.add("trim", w2[e.variant ?? 0], n, o - 0.1, a + s * 0.46, 6.7, 0.25, 1.68, t);
    i.add("light", 16768417, n, o - 0.25, a + s * 0.82, 2.43, 0.052, 0.18, t);
  }
}
