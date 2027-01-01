// branch-justification: ①本文件复刻 vendor I7/T7 的 part kind（slab/roof）与 style/design 字面量分支，
//   这些是冻结 oracle 的数据契约；②改成配置字段会偏离 vendor fixture、无法通过 GEN_FULL 对拍。
import type { GenApi } from "./api";
import { A7 } from "./facadeDefault";
import { ROOF_PALETTE_BASE, ROOF_PALETTE_HIGH } from "../data/styles";
import { coordToGrid } from "../layout";
import type { Block, Item, Part } from "../types";

const Nt = [-1, 1] as const;
const yc = 16774620;
const wn = 4281445;
const Fo = 12421200;
const bc = 11298626;
const Uo = 16445913;
const b0 = 4295033;
const D3 = 2570054;
const Rn = 15971665;

type AddFn = (
  type: string,
  color: number,
  dx: number,
  dy: number,
  dz: number,
  w: number,
  h: number,
  d: number,
  yaw?: number,
  roll?: number,
) => Item | null;

export type RoofPart = Part;

/**
 * Vendor `T7` (split@331? L79): high-detail roof clutter for design 8..15.
 * `i` is the local roof-part add wrapper (from I7's `M`), `t`/`s` are roof part w/d,
 * `n` is the style hash `b`.
 */
export function T7(i: AddFn, e: number, t: number, s: number, n: number): void {
  const [, o, a, r] = ROOF_PALETTE_HIGH[e];
  const l = (h: number, f: number, u: number, p: number, m: number, g: number, y: number): Item | null =>
    i("wall", h, f, u, p, m, g, y);
  const c = (h: number, f: number, u: number, p: number): Item | null => l(h, 0, f, 0, t + p, u, s + p);
  const d = (h: number, f: number, u: number, p: number, m: number = o): void => {
    for (const g of Nt) {
      i("glass", h, 0, f, g * (s * 0.5 + 0.034), t - 0.38, u, 0.052);
      for (let y = 1; y < p; y += 1) {
        l(m, (y / p - 0.5) * t, f, g * (s * 0.5 + 0.107), 0.131, u + 0.136, 0.143);
      }
    }
  };
  if (e === 8) {
    i("stone", o, 0, 0.73, 0, t, 1.46, s);
    c(r, 1.445, 0.184, 0.475);
    l(3235681, 0, 2.584, 0, t - 0.27, 2.25, s - 1.69);
    for (const f of Nt) {
      i("zinc", 9365956, 0, 2.589, f * 2.039, t + 0.136, 0.199, 2.562, 0, f * 1.191);
      for (let u = 0; u < 4; u += 1) {
        l(b0, f * (t * 0.5 - 0.076), 1.749 + u * 0.499, 0, 0.163, 0.504, 4.637 - 0.399 * u);
      }
      for (const u of [-3.347, 0, 3.347]) {
        l(Uo, u, 2.272, f * 2.098, 1.692, 1.826, 1.117);
        l(r, u, 2.302, f * 2.686, 1.261, 1.348, 0.098);
        l(5478053, u, 2.322, f * 2.749, 1.013, 1.114, 0.057);
        l(Uo, u, 2.339, f * 2.797, 0.084, 1.226, 0.067);
        l(b0, u, 3.213, f * 2.113, 1.918, 0.202, 1.531);
      }
      for (const u of [-5, -1.672, 1.672, 5]) {
        i("wall", b0, u, 2.643, f * 2.152, 0.076, 0.098, 2.557, 0, f * 1.191);
      }
    }
    l(b0, 0, 3.768, 0, t + 0.208, 0.172, 3.313);
    const h = n % 2 ? 4.15 : -4.15;
    i("brick", 11560002, h, 4.111, 0, 1.063, 0.974, 1.666);
    l(Uo, h, 4.644, 0, 1.21, 0.196, 1.764);
    for (const f of Nt) i("pole", 11360832, h, 4.948, f * 0.448, 0.253, 0.469, 0.253);
  } else if (e === 9) {
    l(r, 0, 1.497, 0, t, 2.994, s);
    c(a, 0.267, 0.533, 0.228);
    d(7461855, 1.746, 2.148, 5);
    c(o, 2.96, 0.181, 0.462);
    for (const h of Nt) {
      const f = h === 1 ? -0.311 : -0.18;
      const u = h * 1.546;
      const p = 3.092 - Math.sin(f) * 1.59;
      i("wall", o, 0, p, u, t + 1, 0.231, 3.249, 0, h * f);
      i("wall", a, 0, p - 0.157, u, t + 0.735, 0.136, 3.088, 0, h * f);
      for (const m of Nt) {
        l(r, m * 3.538, 3.107 - Math.sin(f), h * 2.147, 0.176, 0.287 - 2 * Math.sin(f), 0.155);
      }
      l(5745854, h * (t * 0.5 + 0.018), 1.732, 0, 0.11, 2.153, s - 0.379);
    }
  } else if (e === 10) {
    i("redbrick", 15710881, 0, 1.348, 0, t, 2.696, s);
    c(D3, 2.641, 0.262, 0.393);
    for (const h of Nt) {
      l(r, 0, 1.496, h * 1.916, 2.958, 1.524, 0.13);
      for (const f of [0.922, 1.249, 1.576, 1.903]) {
        l(7109248, 0, f, h * 2.033, 2.648, 0.131, 0.204);
      }
    }
    for (const h of Nt) {
      const f = h === 1 ? 3.615 : 2.324;
      const u = h * 0.89;
      const p = h * 0.28;
      const m = h === 1 ? 12675141 : 8622233;
      i("pole", r, u, 3.029, p, 0.846, 0.513, 0.846);
      i("pole", m, u, 3.185 + f * 0.5, p, 0.684, f, 0.684);
      for (const g of [0.13, 0.56, 0.959]) i("pole", D3, u, 3.18 + f * g, p, 0.736, 0.135, 0.736);
      i("pole", h === 1 ? 15650213 : r, u, 3.186 + f, p, 0.767, 0.161, 0.767);
      i("pole", 1713453, u, 3.28 + f, p, 0.554, 0.037, 0.554);
    }
  } else if (e === 11) {
    l(r, 0, 1.564, 0, t, 3.128, s);
    c(o, 0.31, 0.62, 0.221);
    d(6464937, 1.763, 2.121, 4, o);
    c(a, 2.852, 0.218, 0.525);
    c(o, 3.089, 0.296, 0.834);
    for (const h of Nt) {
      l(o, h * (t * 0.5 - 0.208), 1.514, 0, 0.536, 3.028, s + 0.239);
      for (let f = -1; f <= 1; f += 1) {
        l(a, -3 + f * 0.709, 1.758, h * (s * 0.5 + 0.184), 0.143, 2.377, 0.531);
      }
    }
    l(13924182, 1.49, 3.422, 0, 5.157, 0.45, 2.957);
    for (let h = 0; h < 4; h += 1) {
      i("leaf", h % 2 ? 9090129 : 5275467, -0.212 + h * 1.13, 3.725, 0, 0.784, 0.552, 0.991, h);
    }
  } else if (e === 12) {
    i("tile", o, 0, 1.385, 0, t, 2.77, s);
    d(5015678, 1.322, 1.514, 6, a);
    c(a, 2.728, 0.325, 0.31);
    c(Rn, 2.934, 0.128, 0.078);
    l(o, 0, 3.553, 0, 7.479, 1.293, 4.582);
    l(a, 0, 4.199, 0, 7.718, 0.254, 4.797);
    l(r, 0, 5.124, 0, 3.815, 2.983, 3.902);
    l(Rn, 0, 6.625, 0, 4.046, 0.181, 4.053);
    l(a, 0, 6.96, 0, 3.12, 0.595, 3.12);
    l(Rn, 0, 7.31, 0, 1.942, 0.216, 1.942);
    i("pole", Rn, 0, 7.99, 0, 0.119, 1.416, 0.119);
    for (const h of Nt) {
      for (const f of Nt) {
        l(o, 2.225 * f, 4.953, h * 1.764, 0.593, 1.633, 0.73);
        l(Rn, 2.225 * f, 4.916, h * 2.168, 0.234, 1.838, 0.148);
      }
      for (const [f, u, p] of [
        [1.12, Rn, 1.984],
        [0.91, 2308924, 2.053],
      ] as const) {
        i("pole", u, 0, 5.388, h * p, f, 0.092, f, 0, Math.PI * 0.5);
      }
      l(Uo, 0.218, 5.391, h * 2.12, 0.514, 0.114, 0.058);
      l(Uo, 0, 5.698, h * 2.12, 0.115, 0.671, 0.058);
    }
  } else if (e === 13) {
    l(r, 0, 1.831, 0, t, 3.662, s);
    c(a, 0.359, 0.718, 0.11);
    d(3763622, 2.168, 2.553, 3, 7576789);
    c(7576789, 3.63, 0.237, 0.297);
    l(4151159, 0, 3.98, 0, t - 0.63, 0.596, s - 0.487);
    const h = n % 2 ? 1 : -1;
    for (const f of Nt) {
      for (let u = 0; u < 5; u += 1) {
        const p = h * (4.66 - u * 0.849);
        const m = 4.203 + u * 0.457;
        l(u % 2 ? o : 9085646, p, m * 0.5, f * 2.803, 0.302, m, 0.625);
        if (f === 1) l(6456750, p, m - 0.206, 0, 0.311, 0.422, 5.653);
      }
      l(o, -4.855 * h, 1.874, f * 2.771, 0.226, 3.746, 0.366);
    }
    l(a, -2.38 * h, 4.665, 0, 3.611, 0.841, 3.942);
    i("pole", o, -3 * h, 6.112, 0, 0.104, 2.137, 0.104);
    i("light", 16474177, -3 * h, 7.194, 0, 0.178, 0.201, 0.178);
  } else if (e === 14) {
    i("stucco", o, 0, 1.349, 0, t, 2.698, s);
    c(a, 2.692, 0.238, 0.411);
    for (const f of Nt) {
      i("clay", 16759690, 0, 3.215, f * 1.345, t + 0.532, 0.247, 2.921, 0, f * 0.333);
      for (const u of [-3.54, 0, 3.54]) {
        l(a, u, 1.34, f * 2.436, 1.822, 1.825, 0.17);
        l(3688786, u, 1.37, f * 2.538, 1.517, 1.635, 0.103);
      }
      for (let u = 0; u < 3; u += 1) {
        i("stucco", o, f * (t * 0.5 - 0.158), 2.908 + u * 0.293, 0, 0.275, 0.312, 4.514 - 1.532 * u);
      }
    }
    l(a, 0, 3.735, 0, t + 0.674, 0.212, 0.284);
    const h = n % 2 ? 2.673 : -2.673;
    l(o, h, 3.706, 0, 2.226, 1.296, 2.152);
    for (const f of Nt) {
      for (const u of Nt) l(Uo, h + f * 0.878, 5.031, u * 0.822, 0.389, 1.486, 0.49);
    }
    i("pole", Rn, h, 5.184, 0, 0.366, 1.092, 0.366);
    i("pole", 12419906, h, 4.742, 0, 0.531, 0.272, 0.531);
    l(Uo, h, 5.799, 0, 2.564, 0.234, 2.524);
    l(a, h, 6.025, 0, 2.747, 0.287, 2.734);
    l(a, h, 6.227, 0, 1.695, 0.264, 1.692);
  } else if (e === 15) {
    l(o, 0, 1.263, 0, t, 2.526, s);
    c(a, 0.358, 0.543, 0.265);
    c(a, 2.643, 0.314, 0.862);
    for (const h of Nt) {
      l(3689557, 0, 1.575, h * 2.387, t - 0.417, 1.736, 0.144);
      for (let f = -4; f <= 4; f += 1) {
        l(a, f * 1.218, 1.525, h * 2.501, 0.163, 2.247, 0.258);
      }
      i("zinc", 5927827, 0, 3.521, h * 1.041, t + 0.765, 0.254, 2.375, 0, h * 0.446);
      i("zinc", 7570841, 0, 2.941, h * 2.658, t + 1.219, 0.211, 1.381, 0, h * 0.122);
      l(r, 0, 2.869, h * 3.314, t + 1.379, 0.252, 0.275);
      for (let f = 0; f < 4; f += 1) {
        l(a, h * (t * 0.5 - 0.195), 2.909 + f * 0.304, 0, 0.389, 0.312, 4.105 - f * 1.103);
      }
    }
    l(r, 0, 4.086, 0, t + 1.243, 0.312, 0.388);
  }
}

/**
 * Vendor `I7` (split@? L86): default roof branch details (design-shaded slab recolor,
 * 3 main roof blocks + side roof blocks + edge rails, style-specific or T7 clutter).
 * `style` is the block style (`e.style`).
 */
export function I7(i: GenApi, e: Block, style: number): void {
  const s = e.layers[e.floors];
  const n = s.filter((j) => j.kind === "slab");
  const roofs = s.filter((j) => j.kind === "roof");
  const [o, a, r, ...l] = roofs;
  const c = n[0].y + n[0].h * 0.5;
  const d = ROOF_PALETTE_HIGH[e.design ?? 0];
  const [h, f, u, p, m] = d || ROOF_PALETTE_BASE[style];
  const g = coordToGrid(e.z) % 10;
  const y = coordToGrid(e.x) % 10;
  const b = (g * 17 + y * 13 + e.floors * 5) % 7;
  const w = (g * 3 + y + e.floors) % 2 ? 1 : -1;
  const x = style === 1 || style === 5;
  const v = style === 0 || style === 2 || style === 6;
  for (const j of n) {
    const q = Math.abs(j.z - e.z) > 6 || Math.abs(j.x - e.x) > 6;
    const R = Math.round((j.x - e.x + 7.5) / 3);
    const H = !!d && R === 1;
    j.items[0].c.setHex(h).multiplyScalar(q ? 0.83 : H ? 0.92 : 1);
  }
  function M(j: Part, q: number, R: number, H: number, O: number, D: number): AddFn {
    const V = e.x + q;
    const K = e.z + R * w;
    Object.assign(j, { x: V, y: c + O * 0.5, z: K, w: H, h: O, d: D });
    j.box.min.set(V - H * 0.5, c, K - D * 0.5);
    j.box.max.set(V + H * 0.5, c + O, K + D * 0.5);
    return (U, Q, Y, _, G, J, ee, ne, oe = 0, ue = 0) =>
      i.add(U, Q, V + Y, c + _, K + G * w, J, ee, ne, j, oe * w, ue * w);
  }
  for (const j of l) {
    const q = j.w > j.d;
    const R = Math.sign(q ? j.z - e.z : j.x - e.x);
    const H = (O: string, D: number, V: number, K: number, U: number, Q = 0): void => {
      const Y = q ? 17.8 + U + Q * 2 : 17.8 - U + Q * 2;
      i.add(O, D, j.x + (q ? 0 : Q * R), c + V, j.z + (q ? Q * R : 0), q ? Y : U, K, q ? U : Y, j);
    };
    H(style === 2 ? "brick" : "wall", f, 0.275, 0.55, 0.225);
    H("wall", x ? p : f, 0.59, 0.1, 0.44, 0.08);
    H("wall", u, 0.013, 0.12, 0.51, 0.194);
    if (!x) H("wall", f, 0.148, 0.16, 0.62, 0.241);
    if (d) A7(i, e.design ?? 0, j, q, R, c, H);
    else if (v || style === 4) {
      const O = style === 4 ? [-5.2, -3.9, 3.9, 5.2] : [-5.94, 0, 5.94];
      for (const D of O) {
        i.add("wall", f, j.x + (q ? D : 0), c + 0.43, j.z + (q ? 0 : D), q ? 0.58 : 0.46, style === 4 ? 1.16 : 0.74, q ? 0.46 : 0.58, j);
      }
    }
  }
  function C(j: Part, q: number, R: number): void {
    const H = M(j, q, R, 3.64, 1.45, 2.2);
    H("wall", p, 0, 0.133, 0, 3.64, 0.266, 2.17);
    H("concrete", 14869983, 0, 0.815, 0, 3.48, 1.18, 2.1);
    H("wall", wn, 0, 0.8, -1.062, 3.09, 0.78, 0.046);
    for (const O of [-1, 1] as const) {
      const D = 0.86 * O;
      H("pole", 9016989, D, 1.408, 0, 0.777, 0.13, 0.777);
      H("pole", 2372420, D, 1.495, 0, 0.656, 0.052, 0.656);
      for (const V of [-1, 1]) H("wall", 6978949, D, 1.53, 0, 1.15, 0.05, 0.151, V * 0.79);
      H("pole", 12965084, D, 1.555, 0, 0.18, 0.07, 0.18);
    }
    for (const O of [0.53, 0.78, 1.03]) H("wall", 8557985, 0, O, -1.11, 3.12, 0.08, 0.082);
  }
  function z(j: Part, q: number, R: number): void {
    const H = M(j, q, R, 4.82, 0.85, 2.83);
    for (const O of [-1, 1] as const) H("wall", wn, O * 1.87, 0.325, 0.09, 0.14, 0.65, 2.37);
    H("wall", 10992835, 0, 0.644, 0, 4.94, 0.13, 2.99, 0, -0.278);
    for (let O = 0; O < 4; O += 1) {
      for (const D of [-1, 1] as const) {
        H("wall", D === 1 ? 2706802 : 3761547, (O - 1.5) * 1.218, 0.726 + D * 0.201, D * 0.68, 1.16, 0.068, 1.403, 0, -0.278);
      }
    }
  }
  function k(j: Part, q: number, R: number, H: boolean): void {
    const O = M(j, q, R, 4.58, 0.98, 2.23);
    O("stone", m, 0, 0.388, 0, 4.58, 0.776, 2.23);
    O("wall", f, 0, 0.745, 0, 4.72, 0.136, 2.36);
    O("wall", 6837321, 0, 0.826, 0, 4.3, 0.06, 1.964);
    for (let D = 0; D < 5; D += 1) {
      const V = (D - 2) * 0.837;
      O("leaf", [4948060, 9484117, 3766372, 8301132, 4359534][D], V, 1.12, (D % 2 - 0.5) * 0.55, 0.91, 0.48 + (D % 2) * 0.28, 0.99, D);
    }
    if (H) {
      for (const D of [-1, 1] as const) {
        for (const V of [-1, 1] as const) O("wall", bc, D * 2.15, 1.42, V * 0.954, 0.147, 2.84, 0.147);
        O("wall", bc, 0, 2.86, D * 0.954, 5, 0.196, 0.18);
      }
      for (let D = -3; D <= 3; D += 1) O("wall", 13473119, D * 0.747, 3.02, 0, 0.39, 0.16, 3.01);
    } else {
      const D = b % 2 ? -1.14 : 1.14;
      O("pole", bc, D, 1.78, 0, 0.115, 2.02, 0.115);
      const V = style === 7;
      O("leaf", V ? 12609910 : 3764573, D, 2.598, 0, 1.22, 1.35, 1.29);
      O("leaf", V ? 16159640 : 7776339, D - 0.59, 3.17, 0.29, 0.915, 0.947, 0.929);
      O("leaf", V ? 16763584 : 10402137, D + 0.36, 3.44, -0.32, 805 / 1000, 0.82, 0.81);
    }
  }
  function A(j: AddFn, q: number, R: number, H: number, O: number): void {
    j("wall", wn, q, R + O * 0.5, H, 0.096, O, 0.096);
    j("light", 16736319, q, R + O, H, 0.21, 0.226, 0.21);
  }
  const T = ((b % 3) - 1) * 0.71;
  const I = style === 6;
  const E = style === 4;
  const L = style === 7;
  const B: [number, number, number, number, number] =
    style === 2
      ? [T * 2.3, 5.12, 3.78, 5.57, 3.78]
      : style === 0 || I
        ? [0.843 + T, 5.04, I ? 9.85 : 10.58, 3.75, 4.82]
        : E || style === 5
          ? [1 + T, 4.57, E ? 9.77 : 10.95, 4.29, 5.346]
          : style === 3
            ? [0.72 + T, 4.98, 8.89, 3.14, 4.28]
            : [1.04 + T, 4.711, L ? 10.55 : 8.77, 3.2, 4.712];
  const S = M(o, ...B);
  const { w: P, d: N } = o;
  if (d) T7(S, e.design ?? 0, P, N, b);
  else if (style === 2) {
    for (const j of [-1, 1] as const) {
      for (const q of [-1, 1] as const) S("wall", p, j * 1.245, 1.154, q * 1.245, 0.214, 2.31, 0.214);
      S("wall", p, 0, 1.08, j * 1.245, 3.08, 0.14, 0.18);
    }
    S("pole", p, 0, 2.173, 0, 2.1, 0.238, 2.1);
    S("pole", b % 2 ? 12088137 : 10705986, 0, 3.827, 0, 1.881, 3.113, 1.881);
    for (const j of [2.53, 3.73, 5.08]) S("pole", p, 0, j, 0, 1.944, 0.122, 1.944);
    for (let j = 0; j < 4; j += 1) {
      S("pole", j === 0 ? p : 5596785, 0, 5.45 + j * 0.19, 0, 2.12 - j * 0.528, 0.215, 2.12 - j * 0.528);
    }
    for (const j of [-1, 1] as const) S("wall", Fo, j * 0.292, 2.804, -1.985, 0.066, 5.57, 0.071);
    for (let j = 0; j < 8; j += 1) S("wall", wn, 0, 0.373 + j * 0.656, -1.971, 0.643, 0.075, 0.085);
    for (const j of [-1, 1] as const) {
      S("pole", wn, j * 0.69, 1.17, 0.286, 0.171, 2.25, 0.171);
      S("pole", Fo, j * 0.69, 0.35, 0.286, 0.224, 0.227, 0.224);
      S("pole", wn, j * 0.69, 0.244, 1.016, 0.172, 1.495, 0.172, 0, Math.PI / 2);
      S("pole", p, j * 0.69, 0.182, 1.76, 0.281, 0.364, 0.281);
    }
  } else if (style === 0 || style === 6) {
    S("stucco", f, 0, 1.26, 0, P, 2.52, N);
    S("wall", u, 0, 2.468, 0, P + 0.41, 0.209, N + 0.49);
    for (const q of [-1, 1] as const) {
      S(I ? "clay" : "zinc", I ? 16768198 : 7638191, 0, 3.3, q * 1.392, P + 0.54, 0.215, 3.314, 0, q * 0.536);
      for (const R of [-3.39, 0, 3.39]) {
        S("wall", yc, R, 1.286, q * 2.44, 1.79, 1.921, 0.19);
        S("wall", 3429749, R, 1.31, q * 2.558, 1.429, 1.596, 0.093);
        S("wall", f, R, 1.31, q * 2.626, 0.092, 1.62, 0.074);
      }
      for (let R = 0; R < 4; R += 1) {
        S("stucco", f, q * (P * 0.5 - 0.119), 2.762 + R * 0.36, 0, 0.246, 0.365, 4.364 - 1.16 * R);
      }
    }
    S("wall", p, 0, 4.148, 0, P + 0.66, 0.167, 0.273);
    const j = P * 0.5 - 1.49;
    S("brick", 14193262, j, 4.21, 0.7, 0.995, 2.014, 0.968);
    S("wall", f, j, 5.228, 0.7, 1.227, 0.183, 1.151);
  } else if (style === 4 || style === 5) {
    S("wall", f, 0, 1.471, 0, P, 2.942, 5.346);
    for (const j of [-1, 1] as const) {
      S("wall", p, 0, 1.695, j * 2.688, P - 0.5, 1.71, 0.115);
      S("glass", E ? 7781315 : 3699611, 0, 1.662, j * 2.76, P - 0.69, 1.478, 0.062);
      for (const q of [-2, -1, 1, 2]) S("wall", f, q * 1.816, 1.675, j * 2.786, 0.197, 1.77, 0.232);
    }
    S("wall", u, 0, 2.955, 0, P + 0.365, 0.351, 5.753);
    S("wall", f, 0, 3.831, 0, P * 0.722, 1.406, 4.21);
    S("wall", u, 0, 4.533, 0, P * 0.757, 0.235, 4.523);
    if (E) {
      S("wall", f, 0, 5.073, 0, 3.707, 1.06, 3.493);
      S("wall", Fo, 0, 5.635, 0, 3.83, 0.203, 3.679);
      for (const j of [-1, 1] as const) {
        for (const q of [-1, 0, 1]) {
          const R = q ? 4.423 : 5.535;
          S("wall", q ? u : Fo, q * 0.667, R * 0.5, j * 2.427, 0.495, R, 0.962);
        }
      }
      A(S, 0, 5.705, 0, 2.888);
    } else {
      for (const j of [-1, 1] as const) {
        S("wall", p, 0, 3.831, j * 2.115, P * 0.65, 0.987, 0.089);
        for (const q of [3.572, 3.847, 4.122]) S("wall", f, 0, q, j * 2.237, P * 0.643, 0.077, 0.212);
      }
      A(S, -1.85, 4.631, 0.93, 3.12 + b * 0.39);
    }
  } else if (style === 3) {
    S("stucco", f, -2.27, 1.822, 0, 4.35, 3.644, 4.28);
    S("wall", u, -2.27, 3.648, 0, 4.71, 0.206, 4.665);
    S("zinc", 10993352, 2.12, 1.27, 0, 4.602, 2.54, 4.165);
    S("wall", f, 2.246, 2.547, 0, 4.762, 0.164, 4.471);
    for (const j of [-1, 1] as const) {
      S("wall", wn, -2.269, 2.613, j * 2.158, 3.731, 1.128, 0.089);
      S("wall", f, -2.246, 2.592, j * 2.222, 0.181, 1.172, 0.172);
      for (let q = 0; q < 7; q += 1) S("wall", 12157273, 0.253 + q * 0.63, 1.207, j * 2.178, 0.298, 2.394, 0.266, 0.48);
    }
    S("wall", wn, -2.21, 0.98, -2.16, 1.226, 1.959, 0.116);
    S("wall", yc, -2.134, 2.018, -2.519, 1.764, 0.115, 0.862);
    for (const j of [-3.3, -2.39]) {
      S("pole", wn, j, 4.189, 0.812, 0.203, 1.139, 0.203);
      S("pole", f, j, 4.685, 0.812, 0.313, 0.156, 0.313);
    }
  } else {
    S("wall", p, 0, 1.492, 0, P, 2.984, 4.712);
    S("wall", f, 0, 0.28, 0, P + 0.145, 0.56, 4.897);
    for (const j of [-1, 1] as const) {
      S("glass", x ? 6798792 : 9419460, 0, 1.708, j * 2.423, P - 0.31, 2.224, 0.076);
      S("glass", 8629433, j * (P * 0.5 + 0.038), 1.708, 0, 0.076, 2.224, 4.293);
      for (let q = -2; q <= 2; q += 1) S("wall", L ? Fo : f, q * P * 0.223, 1.55, j * 2.495, 0.144, 2.9, 0.185);
    }
    S("wall", u, 0, 2.927, 0, P + 0.732, 0.218, 5.752);
    S("wall", f, 0, 3.152, 0, P + 1.043, 0.265, 6.124);
    S("zinc", x ? 9548998 : 15131097, 0, 3.302, 0, P + 0.494, 0.095, 5.734);
    if (x) {
      for (let j = 0; j < 7; j += 1) S("wall", u, -P * 0.43 + j * 0.45, 1.784, -2.721, 0.203, 2.495, 0.478, -0.48);
    } else {
      S("wall", Fo, 0, 3.432, 0, 8.712, 0.221, 2.957);
      for (const j of [-1, 1] as const) {
        S("wall", 6727347, 0, 3.839, j * 0.744, 8.535, 0.135, 1.652, 0, j * 0.433);
        for (let q = -3; q <= 3; q += 1) {
          S("wall", yc, q * 1.399, 3.89, j * 0.782, 0.122, 0.157, 1.735, 0, j * 0.433);
        }
      }
      S("wall", Fo, 0, 4.244, 0, 8.736, 0.145, 0.17);
    }
  }
  if (style === 2) {
    C(a, -3.67, -3.4);
    if (b % 2) z(r, 4.28, -4.8);
    else k(r, 3.77, -5, false);
  } else if (style === 0 || I) {
    k(a, -3.123, -3.97, !I);
    if (I) z(r, 4.457, -4.93);
    else C(r, 4.657, -4.62);
  } else if (E) {
    k(a, -3.232, -4.43, false);
    k(r, 4.618, -4.43, false);
  } else if (style === 5) {
    C(a, -3.402, -3.366);
    z(r, 4.38, -4.442);
  } else if (style === 3) {
    k(a, -3.154, -3.351, true);
    if (b % 2) k(r, 4.462, -5.51, false);
    else z(r, 4.247, -4.712);
  } else if (x) {
    z(a, -3.339, -3.89);
    C(r, 4.831, -5.178);
  } else {
    k(a, -3.154, -3.351, true);
    k(r, 4.462, -5.51, false);
  }
}
