// branch-justification: ①本文件复刻 vendor Ng/Bg/Dg/qg/Bh 的 neon kind（D/O/H/R/T/M/E/F/B/C/A/V/P 等）
//   与 lintel 字面量分支，这些是冻结 oracle 的数据判别字段；②改成配置字段会偏离 vendor fixture、无法通过
//   GEN_FULL 对拍。
import { Vector3 } from "three";
import type { GenApi, WallPart } from "./api";
import { Or, Rc, Wn, qr, w1, yf, type Rect } from "./atlas";
import { NEON_CHANNEL_COLORS } from "../data/styles";
import type { Block, Item, Part } from "../types";

const Ri = Math.PI;
const Ce = 1513257;
const Ht = 3686489;
const Ki = 9340316;
const xa = 16768935;
const _3 = [1074809, 11018584, 12736799, 5654923, 553321, 8201325];
const bs = 15265270;
const Et = 5398648;
const Lt = 2437191;

function setRect(item: Item | null, rect: Rect): Item {
  if (!item) throw new Error("setRect: skipped owner");
  item.rect = rect;
  return item;
}

function fg(i: GenApi, e: Part | WallPart, t: number, s: number, n: number): void {
  i.add("wyvern", 16777215, t, s, n, 1, 1, 1, e);
  i.add("wyvernWing", 16777215, t, s, n, 1, 1, 1, e);
}

/** Vendor `Bg` (split@111^?): neon curved corner wall (kind R/O/H). */
function Bg(i: GenApi, e: Block, t: WallPart, s: boolean, n: number, o: number): void {
  const a = e.back;
  const r = t.f;
  const l = e.x + 6.16 * n;
  const c = e.z + 6.16 * n;
  const d = (n > 0 ? 0 : Ri) + (s ? 0 : Ri / 4);
  const h = (p: string, m: number, g: number, y: number, b: number): unknown =>
    i.add(p, m, l, o + g, c, y, b, y, t, d);
  h("ncCorner", a ? Ht : 6696818, 1.8, 4.08, 3.6);
  const f = a ? 1.75 : 1.96;
  const u = a ? 16749078 : NEON_CHANNEL_COLORS[((e.channel ?? 0) + r) % 6];
  h("ncArc", a ? (r % 4 === 1 ? 5714753 : 16750878) : 3416147, 1.85, 4.114, f);
  for (let p = 0; p < 5; p += 1) {
    const m = d + (p * Ri) / 20;
    i.add("trim", Ce, l + Math.sin(m) * 4.132, o + 1.85, c + Math.cos(m) * 4.132, 0.087, f, 0.16, t, m);
  }
  h("ncCorner", Ce, 3.31, 4.31, 0.55);
  if (a) {
    h("ncCorner", Ki, 1.57, 4.154, 0.081);
    h("ncCorner", Ce, 0.84, 4.32, 0.22);
  } else {
    h("ncArc", u, 3.32, 4.34, 0.12);
    h("ncArc", xa, 3.11, 4.33, 0.049);
    h("ncArc", 16724363, 0.6, 4.29, 0.098);
  }
  i.add("trim", Ht, l + (s ? 0 : 3.38 * n), o + 1.8, c + (s ? 3.38 * n : 0), s ? 0.22 : 1.5, 3.6, s ? 1.5 : 0.22, t);
  (t as Part).curve = { x: l, z: c, r: 4.1 };
  t.x = l + n * (s ? 1.43 : 3.42);
  t.z = c + n * (s ? 3.42 : 1.43);
  t.w = s ? 3 : 1.61;
  t.d = s ? 1.61 : 3;
  t.box.setFromCenterAndSize(new Vector3(t.x, t.y, t.z), new Vector3(t.w, t.h, t.d));
}

/**
 * Vendor `Ng` (split@191? L1128): neon facade generator (kinds all neon LF chars).
 * `s` horizontal, `n` side, `o` segment 0..5, `a` floor slab top.
 */
export function Ng(
  i: GenApi,
  e: Block,
  t: WallPart,
  s: boolean,
  n: number,
  o: number,
  a: number,
): void {
  const { channel: r, kind: l, back: c, floors: d, brand: h, address: f } = e;
  const u = t.f;
  const p = s ? (n > 0 ? 0 : Ri) : (n * Ri) / 2;
  const m = s ? n : -n;
  const g = m > 0 ? o : 5 - o;
  const y = s ? (n > 0 ? 0 : 2) : n > 0 ? 1 : 3;
  const b = (f ?? 0) + y * 7;
  const w = s ? n > 0 : n * e.x < 0;
  const x = 2 * (((f ?? 0) + (h ?? 0)) % 6) + (n > 0 ? 1 : 0);
  const v = 2 * (((f ?? 0) + (h ?? 0) + (s ? 4 : 0)) % 8) + (n > 0 ? 1 : 0);
  const M = g === 0 || g === 5;
  const C = t.kind === "lintel";
  const z = l === "R" || l === "O" || l === "H";
  const k = NEON_CHANNEL_COLORS[r ?? 0];
  const A = NEON_CHANNEL_COLORS[((r ?? 0) + ((r ?? 0) % 2 ? 1 : 5)) % 6];
  const T = c ? (l === "F" ? 5849416 : l === "B" ? 5259347 : 3555666) : _3[r ?? 0];
  const I = (b + g * 11) % 5;
  const E = (
    D: string,
    V: number,
    K: number,
    U: number,
    Q: number,
    Y: number,
    _: number,
    G = 0,
    J = 0,
  ): Item | null =>
    i.add(D, V, t.x + (s ? m * K : n * G), a + U, t.z + (s ? n * G : m * K), Q, Y, _, t, p, J);
  const L = (
    D: string,
    V: Rect,
    K: number,
    U: number,
    Q: number,
    Y: number,
    _: number,
    G = 16777215,
  ): Item => setRect(E(D, G, K, U, Q, Y, 1, _, 0), V);
  const B = (D: number, V: number, K: number, U: number): unknown => E("ncTube", D, 0, V, 3, K, 0.055, U);
  const S = (
    D: string,
    V: Rect,
    K: number,
    U: number,
    Q: number,
    Y: number,
    _: number,
    G: number,
  ): void => {
    if (u < K || u >= K + U || g < Q || g >= Q + Y) return;
    const J = u === K;
    const ee = u === K + U - 1;
    const ne = 3.6 - 0.17 * (Number(J) + Number(ee));
    const oe = 1.8 + 0.085 * (Number(J) - Number(ee));
    E("trim", Ce, 0, oe, 3, ne, 0.24, _ - 0.15);
    L(D, Wn(V, g - Q, u - K, Y, U), 0, oe, 3, ne, _);
    if (ee || J) B(G, ee ? 3.45 : 0.15, 0.069, _ + 0.045);
    for (const ue of [-1, 1]) {
      if (g === (ue < 0 ? Q : Q + Y - 1)) E("trim", Ki, ue * 1.46, oe, 0.09, ne, 0.19, _ - 0.018);
    }
  };
  if (z && o === (n > 0 ? 5 : 0)) {
    E("wall", T, 0, 1.8, 3, 3.6, 0.3);
    Bg(i, e, t, s, n, a);
    return;
  }
  if (!u) {
    const D = c ? (g < 3 ? 16740651 : 2280422) : k;
    if (C) {
      E("trim", Ce, 0, 3.14, 3, 0.89, 0.42);
      E("trim", Ki, g === 2 ? -1.42 : 1.42, 1.34, 0.15, 2.68, 0.48);
      E("ncTube", xa, 0, 2.69, 2.69, 0.068, 0.19, 0.22);
    } else {
      E("wall", T, 0, 0.22, 3, 0.44, 0.5);
      E("trim", Ce, 0, 3.12, 3, 0.96, 0.54);
      E("pane", 5803691, 0, 1.54, 3, 2.23, 1, -0.06);
      E("trim", Ki, -1.436, 1.54, 0.14, 2.25, 0.42);
      E("trim", Ce, 0, 1.54, 0.073, 2.25, 0.24);
      if (M) {
        E("wall", Ht, 0, 1.56, 2.48, 2.37, 0.54);
        if ((g === 5 && c) || I === 2) {
          L("ncPrint", qr[2], 0, 1.6, 2.26, 2.11, 0.289, 11900332);
        } else if (I === 3 || (I === 4 && c)) {
          L("ncAd", Rc[(b + g) % 9], 0, 1.55, 1.98, 2.01, 0.29, c ? 11706782 : 16777215);
          E("ncTube", D, 0, 2.64, 1.98, 0.055, 0.09, 0.3);
        } else {
          L("ncPrint", qr[(b + g) % 2], 0, 1.46, 1.9, 2.23, 0.29, c ? 12036276 : 16777215);
          E("trim", Ce, 0, 0.25, 2.19, 0.38, 0.91, 0.29);
        }
      } else if ((g === 1 || g === 4) && I !== 0 && (!c || I < 3)) {
        const V = g === 1 ? -0.68 : 0.68;
        E("trim", Ce, V, 1.55, 1.4, 2.25, 0.2, 0.25);
        L("ncTall", Or[(b + g) % 4], V, 1.56, 1.3, 2.14, 0.37, c ? 13283991 : 16777215);
      }
      E("trim", c ? Ht : T, 0, 3.21, 3, 0.61, 1.42, 0.49);
      if (!c || b % 3 !== 2) B(D, 3.31, 0.105, 1.216);
      if (!c || b % 3 !== 1) B(c ? 16758875 : xa, 2.967, 0.045, 1.217);
      E("light", 16760167, 0, 2.897, 1.7, 0.043, 0.25, 0.75);
      if (!s && (g === 2 || g === 3)) {
        E("trim", Ce, 0, 3.42, 3, 1.49, 0.13, 1.32);
        L("ncPrint", Wn(w1[x % 12], g - 2, 0, 2, 1), 0, 3.42, 3, 1.42, 1.4);
      }
    }
    return;
  }
  const P = (l === "E" || l === "T") && (g === 1 || g === 4);
  const N = P || (c && (M || (l === "F" && g === 3)));
  const j = l === "C" || l === "H" || l === "E" || l === "D";
  const q = j ? 0.25 : c ? 0.98 : 0.55;
  const R = j ? 3.31 : c ? 2.62 : 2.81;
  if (N) {
    E("concrete", T, 0, 1.8, 3, 3.6, 0.41);
    E("trim", Ce, 0, 3.5, 3, 0.145, 0.59);
    if (P) {
      E("trim", Ki, 0, 1.8, 0.84, 3.6, 1.18, 0.16);
      E("ncTube", u % 4 ? k : 16732724, 0, 1.86, 0.127, 3.34, 0.093, 0.78);
    } else {
      E("pole", Ki, -1, 1.8, 0.117, 3.61, 0.117, 0.33);
      if ((u + b) % 3 === 0) {
        E("trim", Ce, 0.27, 2.41, 1.95, 1.3, 0.61, 0.4);
        L("ncPrint", qr[2], 0.27, 2.41, 1.85, 1.18, 0.72, 9598347);
      }
    }
  } else {
    E("wall", T, 0, q / 2, 3, q, 0.39);
    E("trim", Ce, 0, (R + 3.6) / 2, 3, 3.6 - R, 0.44);
    E("pane", 3698347, 0, (q + R) / 2, 3, R - q, 1, -0.07);
    E("trim", c ? Ht : Ki, -1.421, 1.8, 0.16, 3.6, 0.49);
    if (!j || c) E("trim", Ce, 0, 1.8, 0.069, R - q, 0.25);
    if (c && (b + g * 3 + u * 7) % 5 === 0) {
      L("ncPrint", qr[3], 0, (q + R) / 2, 2.78, R - q, 0.067, u % 2 ? 13867894 : 15061503);
    }
    if (c && l === "B" && s) {
      E("trim", Ht, 0, 0.12, 3, 0.25, 1.27, 0.52);
      E("trim", Ce, 0, 0.68, 3, 0.96, 0.16, 1.02);
      E("trim", Ki, 0, 1.16, 3, 0.063, 0.184, 1.02);
    }
  }
  if (c) {
    if (u === d - 1 || u % 4 === 2) {
      E("trim", Ht, 0, 3.32, 3, 0.34, 1.27, 0.23);
      if ((g + b) % 5 === 1) E("ncTube", u === d - 1 ? k : 16751911, 0, 3.11, 2.54, 0.057, 0.097, 0.72);
    }
    if (w) {
      if (l === "R" || l === "T" || l === "M") {
        const D = l === "T" ? 0 : l === "R" ? 1 : b % 4;
        S("ncTall", Or[D], 2, 4, 2, 2, 1.08, 14696771);
      } else if (l === "F" || l === "E") {
        S("ncAd", Rc[(b + 4) % 9], 1, 3, 1, 3, 1.12, 1494254);
      }
    } else if (b % 3 === 0) {
      S("ncTall", Or[(b + 1) % 4], 1, 3, 2, 2, 1.06, Ki);
    }
  } else {
    const D = u === d - 1;
    const V = d <= 4;
    if (V) {
      E("trim", T, 0, 3.13, 3, 0.83, 1.31, 0.39);
      B(D || V ? k : A, 3.4, 0.12, 1.07);
      B(D ? 16758313 : A, 2.91, V ? 0.16 : 0.076, 1.069);
      for (let K = -2; K <= 2; K += 1) E("ncTube", xa, K * 0.56, 3.16, 0.11, 0.1, 0.068, 1.078);
    }
    if (j && M) {
      E("trim", Ht, 0, 1.8, 1.09, 3.6, 0.94, 0.55);
      for (const K of [-0.31, 0.31]) E("ncTube", A, K, 1.8, 0.068, 3.6, 0.11, 1.05);
    }
    if (w) {
      if (l === "H" || l === "O") S("ncTall", Or[b % 4], 2, 4, 2, 2, 1.23, A);
      if (l === "D" || l === "C" || l === "A") {
        const K = Math.min(3, d - 1);
        const U =
          l === "D"
            ? s
              ? 3
              : 6
            : l === "C"
              ? s
                ? e.x > 0
                  ? 7
                  : 0
                : e.x > 0
                  ? 5
                  : 2
              : [4, 8, 1, 2][b % 4];
        S("ncAd", Rc[U], 1, K, 1, 3, 1.25, A);
      }
      if (l === "V" || l === "P") S("ncPrint", w1[((h ?? 0) + y + 1) % 12], 1, 1, 1, 4, 1.2, A);
    }
  }
  const H = c && d >= 6 ? 4 : 2;
  const O = z ? (s ? 0 : 5) : b % 2 ? 0 : 5;
  if (g === O && u <= Math.min(d - 1, H) && (c || d > 3)) {
    const D = t.x + (s ? 0 : n * 1.51);
    const V = t.z + (s ? n * 1.51 : 0);
    E("trim", Ki, 0, 1.8, 0.19, 0.22, 1.33, 0.66);
    E("trim", Ce, 0, 1.8, 0.37, 3.6, 1.59, 1.51);
    for (const K of [-1, 1]) {
      const U = p + (K * Ri) / 2;
      setRect(
        i.add("ncPrint", 16777215, D + 0.2 * Math.sin(U), a + 1.8, V + 0.2 * Math.cos(U), 1.52, 3.59, 1, t, U),
        Wn(yf[(v + 6 * Math.floor((u - 1) / 2)) % 16], 0, (u - 1) % 2, 1, 2),
      );
    }
    E("ncTube", c ? 16733754 : A, 0, 1.8, 0.16, 3.55, 0.08, 2.329);
  }
}

/** Vendor `Dg` (split@188414 L1129): neon sign generator. */
export function Dg(i: GenApi, e: Block, t: WallPart, s: number): void {
  const { x: n, y: o, z: a } = t;
  const r = NEON_CHANNEL_COLORS[e.channel ?? 0];
  i.add("trim", Ce, n, o + 0.12, a + s * 0.55, 6.25, 0.86, 1.94, t);
  i.add("ncTube", r, n, o - 0.23, a + s * 1.54, 6.23, 0.12, 0.1, t);
  i.add("trim", Ce, n, o + 0.53, a + s * 1.49, 6.4, 1.78, 0.23, t);
  setRect(
    i.add("ncPrint", 16777215, n, o + 0.53, a + s * 1.63, 6.27, 1.69, 1, t, s > 0 ? 0 : Ri),
    w1[e.brand ?? 0],
  );
  for (const l of [-1, 1]) {
    i.add("ncTube", e.back ? 16741717 : r, n + l * 2.938, o - 1.37, a + s * 0.24, 0.086, 2.73, 0.21, t);
  }
}

/** Vendor `Bh`: neon hood above roof entrance (`qg` helper). */
function Bh(i: GenApi, e: Block, t: Part, s: number, n: number): void {
  const { w: o, h: a } = t;
  const r = NEON_CHANNEL_COLORS[e.channel ?? 0];
  const l = a * 0.64;
  const c = (
    h: string,
    f: number,
    u: number,
    p: number,
    m: number,
    g: number,
    y: number,
    b = 0,
    w = 1,
  ): Item | null =>
    i.add(
      h,
      f,
      t.x + Math.cos(n) * u + Math.sin(n) * b,
      s + p,
      t.z - Math.sin(n) * u + Math.cos(n) * b,
      m,
      g,
      y,
      t,
      n + (w === 1 ? 0 : Ri),
    );
  for (const h of [-1, 1]) {
    c("trim", Ht, h * o * 0.32, a * 0.29, 0.44, a * 0.58, 0.56);
    c("trim", Ce, h * o * 0.32, 0.26, 1.46, 0.52, 2);
  }
  const d = a - l * 0.5;
  c("trim", Ce, 0, d, o + 0.55, l + 0.65, 0.79);
  c("ncTube", r, 0, d, o + 0.29, l + 0.32, 0.83);
  c("trim", Ht, 0, d, o + 0.05, l + 0.11, 0.94);
  for (const h of [-1, 1]) {
    const f = [1, 5, 8, 4, 0, 7, 2, 11, 6, 9, 10, 4][
      ((e.brand ?? 0) + (e.address ?? 0) + Math.floor((e.address ?? 0) / 7) + (h < 0 ? 5 : 0)) % 12
    ];
    setRect(c("ncPrint", 16777215, 0, d, o, l, 1, 0.49 * h, h), w1[f]);
    c("ncTube", xa, h * (o * 0.5 + 0.39), d, 0.14, l * 0.6, 0.48);
  }
}

/** Vendor `qg` (split@188? L1130): neon roof generator. */
export function qg(i: GenApi, e: Block, t: number, s: number): void {
  const { x: n, z: o, kind: a, back: r, channel: l, address: c } = e;
  const d = NEON_CHANNEL_COLORS[l ?? 0];
  const h = NEON_CHANNEL_COLORS[((l ?? 0) + 1) % 6];
  const f = (g: number, y: number, b: number, w: number, x: number): Part =>
    i.part(e, t, "roof", n + g, s + w / 2, o + y, b, w, x) as Part;
  const u = (g: Part, y: number, b: number, w: number): Item | null =>
    i.add("ncRing", y, g.x, s + b, g.z, w, w, w, g, 0, Ri / 2);
  const p = (g: Part, y: number, b: number, w: number, x: number): Item | null =>
    i.add("ncDrum", y, g.x, s + b, g.z, w, x, w, g);
  const m = (g: Part, y: number): void => {
    i.add("pole", Ki, g.x, s + y * 0.5, g.z, 0.082, y, 0.082, g);
    i.add("ncTube", 16723990, g.x, s + y, g.z, 0.19, 0.28, 0.19, g);
    for (let b = 0; b < 3; b += 1) {
      i.add("trim", Ki, g.x, s + y - 1 - b * 0.74, g.z, 1.12 + b * 0.63, 0.088, 0.12, g);
    }
  };
  if (a === "D") {
    const g = f(2.1, 1, 11.5, 14.8, 9.5);
    p(g, Ce, 0.55, 4.85, 1.1);
    for (let y = 0; y < 4; y += 1) {
      const b = 4.89 - y * 0.68;
      p(g, Ht, 1.06 + y * 0.33, b, 0.35);
      u(g, y % 2 ? 649983 : 16720485, 1.13 + y * 0.33, b + 0.02);
    }
    for (let y = -1; y <= 1; y += 1) {
      i.add("trim", Ce, g.x + 0.7 * y, s + 4.4, g.z, 0.32, 4.2, 0.34, g);
      i.add("ncTube", 506862, g.x + 0.7 * y, s + 4.4, g.z + 0.2, 0.061, 4.2, 0.05, g);
    }
    fg(i, g, g.x, s + 10, g.z);
    return;
  }
  if (a === "O" || a === "H" || a === "R") {
    const g = f(1.22, 1.47, 10, r ? 5 : 8, 10);
    const y = r ? 2 : a === "H" ? 4 : 3;
    for (let b = 0; b < y; b += 1) {
      const w = 5.61 - b * 0.95;
      const x = b * 1.85;
      p(g, b % 2 ? Ht : Ce, x + 0.91, w, 1.84);
      p(g, r ? Ht : _3[l ?? 0], x + 0.48, w + 0.15, 0.76);
      u(g, r ? 13256470 : b % 2 ? d : h, x + 1.57, w + 0.06);
      if (!r) u(g, b % 2 ? xa : 16721341, x + 0.22, w + 0.23);
    }
    m(g, y * 1.85 + 3.62);
  } else if (r) {
    const g = f(0.87, -3.68, 8.74, 3.36, 6.46);
    i.add("wall", Ht, g.x, g.y, g.z, g.w, g.h, g.d, g);
    i.add("trim", Ce, g.x, s + 3.34, g.z, 9.04, 0.46, 6.92, g);
    for (const y of [-1, 1]) {
      setRect(i.add("ncPrint", 11899279, g.x + 2 * y, s + 1.64, g.z + 3.26, 3.5, 2.46, 1, g), qr[2]);
    }
    if (a === "T" || a === "M" || a === "E") {
      const y = f(4.64, 4, 3.83, 5.91, 3.84);
      p(y, Ce, 2.85, 1.91, 5.69);
      for (let b = 0; b < 3; b += 1) u(y, b === 2 ? d : 11155749, 1 + b * 2.2, 1.948);
      m(y, 8 + ((c ?? 0) % 6));
    }
    if (a === "E" || a === "F") Bh(i, e, f(-1.41, 5.7, 7.78, 5.44, 1.88), s, 0);
  } else {
    const g = a === "V" ? Math.sign(-n) * Ri * 0.28 : ((c ?? 0) % 3 - 1) * 0.17;
    Bh(i, e, f(1.1, 2.41, 11.7, a === "A" ? 6.97 : 6.1, 2.9), s, g);
    const y = f(1, -4.74, 9.27, 2.83, 4.18);
    i.add("wall", _3[l ?? 0], y.x, y.y, y.z, y.w, y.h, y.d, y);
    i.add("trim", Ce, y.x, s + 2.94, y.z, 9.56, 0.38, 4.42, y);
    i.add("ncTube", h, y.x, s + 2.99, y.z, 9.63, 0.12, 4.49, y);
  }
}
