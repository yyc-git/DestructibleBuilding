// branch-justification: ①本文件复刻 vendor l7/c7/r7/ey 的 part kind（sign/wall）与 shopSigns 类型字面量
//   分支，这些是冻结 oracle 的数据判别字段；②改成配置字段会偏离 vendor fixture、无法通过 GEN_FULL 对拍。
import {
  CanvasTexture,
  Color,
  DoubleSide,
  MeshBasicMaterial,
  MeshLambertMaterial,
  SRGBColorSpace,
  type Texture,
} from "three";
import type { GenApi, WallPart } from "./api";
import { E5 } from "../geom/roof";
import {
  SHOP_SIGN_CROPS,
  SHOP_SIGN_FRAME_STYLES,
  SHOP_SIGNS,
} from "../data/styles";
import { coordToGrid } from "../layout";
import type { Block } from "../types";

const Ln = 13605207;
const Yt = 2438467;
const ih = 16772550;
const V6: ReadonlySet<number> = new Set(SHOP_SIGN_FRAME_STYLES);

/** Vendor `J5(i, e, t)`: encodes (shop, crop, indexPlate) into instance color components. */
export function J5(i: number, e: number, t = 0): Color {
  return new Color((i + 0.5) / 32, (e + 0.5) / 9, (t + 0.5) / 100);
}

/** Vendor `t7`: 7 color anchors per shop sign (sc rows). */
export const t7: Color[][] = SHOP_SIGNS.map((_row, idx) =>
  Array.from({ length: 7 }, (_v, s) => J5(idx, s)),
);

type AddV = (
  owner: WallPart,
  type: string,
  color: number | Color,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  yaw?: number,
  roll?: number,
) => unknown;

/** Vendor `c7` (split@15526 L59): shop-sign wall panels/board (l7 helper). */
function panelC7(
  e: Block,
  side: number,
  t: AddV,
  design: number,
  primary: number,
  accent: number,
  colors: Color[],
): void {
  const r = (h: number, f: number) =>
    e.layers[h].find(
      (u) =>
        u.kind === "wall" &&
        side * (u.x - e.x) > 8 &&
        Math.abs(u.z - e.z - side * f) < 0.4,
    );
  const l = r(1, 1.5);
  if (l) {
    const h = design === 12 || design === 13 || design === 10;
    const f = h ? 3.14 : 2.59;
    const u = f * 0.325;
    const p = 10.81;
    for (const m of [-1, 1]) {
      t(l, "trim", Yt, 9.96, 5.34 + m * f * 0.401, 0.207, 2.04, 0.09, 0.143);
      t(l, "trim", Yt, 9.13, 5.34 + m * f * 0.401, 0.207, 0.344, 0.294, 0.292);
    }
    t(l, "trim", primary, p, 5.34, 0.207, u + 0.1, f + 0.115, 0.244);
    t(l, "shopSigns", colors[6], p, 5.34, 0.207, u, f, 0.27);
    if (h) t(l, "light", accent, p + u * 0.5 + 0.048, 5.34, 0.207, 0.028, f, 0.248);
  }
  const c = design === 9 || design === 13;
  const d = design === 10 || design === 15;
  for (const h of [-7.5, -4.5, -1.5, 1.5, 4.5]) {
    const f = r(0, h);
    if (!f) continue;
    const u = (
      m: string,
      g: number | Color,
      y: number,
      b: number,
      w: number,
      x: number,
      v: number,
      M: number,
    ): void => {
      t(f, m, g, w, b, h - y, x, v, M, Math.PI * 0.5);
    };
    if (h === -7.5) {
      u("trim", primary, 0, 3.122, 9.159, 2.989, 0.855, 0.285);
      u("shopSigns", colors[0], 0, 3.122, 9.318, 2.878, 0.677, 0.044);
      u("trim", Yt, 0, 2.667, 9.34, 2.995, 0.08, 0.737);
      if (design === 11 || design === 14 || design === 8) {
        u("shopSigns", colors[5], 0, 1.425, 8.642, 2.615, 1.536, 0.063);
      }
      continue;
    }
    const p = d ? 4928812 : primary;
    u("trim", p, 0, 3.034, 9.243, 2.997, d ? 0.245 : 0.148, 0.603);
    u(c ? "light" : "trim", c ? accent : Ln, 0, 3.058, 9.549, 2.969, 0.051, 0.04);
    if (Math.abs(h) > 3) continue;
    if (c) {
      u("trim", Yt, -1.36, 1.67, 9.168, 0.165, 2.607, 0.328);
      u("light", accent, -1.36, 2.164, 9.345, 0.056, 1.456, 0.042);
    } else if (d) {
      for (const m of [1.01, 2.16]) u("trim", p, 0, m, 9.096, 2.952, 0.074, 0.15);
    } else if (design === 12) {
      u("trim", primary, 1.361, 1.643, 9.144, 0.249, 2.704, 0.31);
      u("trim", Ln, 1.361, 1.65, 9.306, 0.055, 2.65, 0.037);
    } else {
      u("trim", primary, 0, 0.641, 9.208, 2.737, 0.307, 0.359);
      for (let m = -1; m <= 1; m += 1) {
        u("leaf", m === 0 ? 5407048 : 9614149, m * 0.852, 0.889, 9.201, 0.546, 0.277, 0.249);
      }
    }
  }
}

/**
 * Vendor `l7(i, e, t)` (split@17210 L58): shopSigns wall items for blocks without a kind
 * (vendor `building` calls `e.kind || l7(this, e, e.style)`).
 */
export function l7(i: GenApi, e: Block, t: number): void {
  const s = e.layers[0];
  const n = coordToGrid(e.x) % 10;
  const o = coordToGrid(e.z) % 10;
  const a = (n * 3 + o * 7 + n * o * 5 + e.floors * 3) % 17;
  const r = e.design ?? t;
  const l = r >= 8 && r < 16;
  const c = J5(0, 7, o * 10 + n);
  for (const d of [-1, 1]) {
    const h = s.find((B) => B.kind === "sign" && d * (B.z - e.z) > 8);
    if (!h) continue;
    const f = (a + (d > 0 ? 1 : 0)) % 2;
    const u = (l ? r : t) * 2 + f;
    const p = SHOP_SIGNS[u];
    const m = t7[u];
    const g = V6.has(u);
    const y = +("0x" + p[2].slice(1));
    const b = parseInt(p[4].slice(1), 16);
    const w = l ? (r === 15 ? 4401956 : y) : g ? Yt : y;
    const x = d === 1 ? 0 : Math.PI;
    const v: AddV = (B, S, P, N, j, q, R, H, O, D = 0, V = 0) =>
      i.add(S, P, e.x + d * N, j, e.z + d * q, R, H, O, B, x + D, V);
    const M = (B: number) =>
      s.find(
        (S) =>
          S.kind === "wall" &&
          Math.abs(S.x - e.x - d * B) < 0.4 &&
          d * (S.z - e.z) > 8,
      );
    const C = g || a % 3 === 1 || r === 11;
    const z = C ? 1.37 : 0.88;
    const k = 8.96 + z;
    const A = C ? k - 0.12 : 9.27;
    const T = u === 14 ? 4.8 : g ? 4.54 : 4.11;
    v(h, "wall", w, 0, 2.75, 8.96 + z / 2, 6.36, 0.17, z);
    v(h, "wall", Ln, 0, 2.77, k + 0.013, 6.42, 0.045, 0.042);
    v(h, "light", 16768923, 0, 2.653, k - 0.17, 5.8, 0.029, 0.09);
    v(h, "wall", w, 0, 3.215, A, T + 0.11, 0.808, 0.19);
    v(h, "shopSigns", m[0], 0, 3.215, A + 0.103, T, 0.754, 0.024);
    if (C) v(h, "wall", w, 0, 3.636, A, T + 0.19, 0.056, 0.32);
    if (r === 12) {
      v(h, "trim", Ln, 0, 3.675, A, 2.73, 0.114, 0.25);
      v(h, "trim", w, 0, 3.756, A, 1.69, 0.105, 0.208);
      for (let B = -7; B <= 7; B += 1) {
        v(h, "light", 16767606, 0.391 * B, 2.68, k + 0.011, 0.103, 0.072, 0.067);
      }
    } else if (r === 13 || r === 9) {
      v(h, "light", b, 0, 3.638, A + 0.133, T + 0.14, 0.035, 0.05);
      v(h, "trim", Yt, 0, 2.63, k - 0.15, 6.45, 0.041, 0.36);
    } else if (r === 15) {
      for (let B = -2; B <= 2; B += 1) v(h, "trim", y, B * 1.088, 2.443, k - 0.09, 1.04, 0.39, 0.054);
      v(h, "trim", 7095345, 0, 2.699, k + 0.038, 6.368, 0.131, 0.096);
    } else if (r === 11) {
      v(h, "trim", ih, 0, 3.667, A, T + 0.365, 0.104, 0.295);
      v(h, "trim", b, 0, 2.72, k + 0.059, 6.408, 0.086, 0.061);
    }
    for (const B of [-1, 1]) {
      const S = M(B * 4.5);
      if (S) {
        v(S, "wall", w, B * 3.075, 1.41, 9.132, 0.224, 2.52, 0.27);
        v(S, "wall", g ? Ln : ih, B * 3.02, 1.49, 9.282, 0.05, 2.34, 0.039);
        v(S, "wall", Yt, B * 3.075, 0.317, 9.14, 0.291, 0.342, 0.35);
        v(S, "light", 16769185, B * 3.25, 2.18, 9.24, 0.124, 0.52, 0.134);
        if (B === 1) {
          v(S, "trim", Ln, 3.68, 1.68, 9.28, 0.742, 0.424, 0.112);
          v(S, "shopSigns", c, 3.68, 1.68, 9.344, 0.701, 0.382, 0.025);
        }
        if (r === 15) {
          v(S, "trim", w, B * 3.482, 2.667, 9.653, 0.075, 0.077, 1.33);
          v(S, "trim", y, B * 3.482, 2.309, 10.184, 0.402, 0.57, 0.42);
          for (const P of [1.998, 2.62]) {
            v(S, "trim", Yt, B * 3.482, P, 10.184, 0.327, 0.078, 0.344);
          }
          v(S, "shopSigns", m[1], B * 3.482, 2.309, 10.408, 0.377, 0.45, 0.034);
        }
        for (const P of [4.5, 7.5]) {
          const N = M(B * P);
          if (!N) continue;
          const j = B * P;
          if (g) {
            v(N, "wall", w, j, 2.93, 9.31, 2.998, 0.183, 0.742);
            v(N, "wall", Ln, j, 2.98, 9.694, 2.994, 0.042, 0.044);
            v(N, "wall", Yt, j, 0.79, 9.136, 2.91, 0.091, 0.285);
            if (r === 9 || r === 13) {
              v(N, "light", b, j, 2.887, 9.698, 2.852, 0.057, 0.038);
              v(N, "trim", Yt, j - B * 1.298, 1.824, 9.14, 0.092, 2.065, 0.29);
            } else if (r === 10 || r === 15) {
              for (let q = -1; q <= 1; q += 1) {
                v(N, "trim", w, j + q * 0.66, 1.846, 9.099, 0.069, 2.056, 0.12);
              }
            }
          } else {
            v(N, "shopSigns", m[2], j, 2.964, 9.619, 2.968, 1.325, 0.065, 0, -1.187);
            v(N, "shopSigns", m[3], j, 2.637, 10.236, 2.96, 0.192, 0.052);
            v(N, "wall", w, j, 2.71, 10.193, 2.989, 0.06, 0.08);
            if (r === 8 || r === 14) {
              v(N, "trim", w, j, 3.28, 9.102, 2.97, 0.091, 0.238);
              for (const q of [-1, 1]) {
                v(N, "trim", Yt, j + q * 1.295, 2.676, 9.657, 0.045, 1.18, 0.048, 0, 1.47);
              }
            }
          }
          if (!g && P === 7.5 && B === (f ? 1 : -1)) {
            v(N, "shopSigns", m[5], j, 1.416, 8.56, 2.04, 1.115, 0.06);
            v(N, "wall", y, j, 0.863, 8.56, 2.2, 0.133, 0.23);
          }
        }
        if (g) {
          for (let P = 0; P < 3; P += 1) {
            v(S, "wall", P === 1 ? Ln : w, B * (3.31 + P * 0.13), 1.51, 9.119, 0.067, 2.687, 0.307);
          }
        } else {
          v(S, "wall", y, B * 4.54, 0.746, 9.209, 2.42, 0.288, 0.385);
          for (const P of [-1, 1]) {
            v(S, "wall", Yt, B * 4.54 + P * 0.92, 0.384, 9.209, 0.087, 0.48, 0.237);
          }
          for (let P = -1; P <= 1; P += 1) {
            v(S, "leaf", P === 0 ? 6395212 : 8957261, B * 4.54 + P * 0.69, 0.945, 9.215, 0.55, 0.228, 0.26);
          }
        }
      }
    }
    const I = f ? 1 : -1;
    const E = M(I * 7.5);
    if (E && !g) {
      v(E, "wall", Yt, I * 6.11, 3.373, 10.063, 0.071, 0.077, 2.056);
      v(E, "wall", Yt, I * 6.11, 2.883, 10.688, 0.114, 0.955, 0.855);
      v(E, "shopSigns", m[1], I * 6.11, 2.859, 10.688, 0.794, 0.832, 0.134, Math.PI / 2);
    }
    const L = s.find(
      (B) =>
        B.kind === "wall" &&
        d * (B.x - e.x) > 8 &&
        Math.abs(B.z - e.z - d * 7.5) < 0.4,
    );
    if (l) panelC7(e, d, v, r, w, b, m);
    if (L) {
      v(L, "wall", Yt, 9.096, 1.835, 7.47, 0.976, 1.567, 0.107, Math.PI / 2);
      v(L, "shopSigns", m[4], 9.161, 1.835, 7.47, 0.891, 1.483, 0.028, Math.PI / 2);
      if (g) {
        v(L, "wall", w, 9.31, 2.93, 7.5, 2.998, 0.183, 0.742, Math.PI / 2);
        v(L, "wall", Ln, 9.694, 2.98, 7.5, 2.994, 0.042, 0.044, Math.PI / 2);
        v(L, "shopSigns", m[1], 9.745, 2.53, 6.435, 0.738, 0.751, 0.118);
      } else {
        v(L, "shopSigns", m[2], 9.619, 2.964, 7.5, 2.968, 1.325, 0.065, Math.PI / 2, -1.187);
        v(L, "shopSigns", m[3], 10.236, 2.637, 7.5, 2.96, 0.192, 0.052, Math.PI / 2);
      }
    }
  }
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx || !ctx.beginPath) return null;
  return { canvas, ctx };
}

/** Vendor `_g()`: 256x256 shoji lattice texture for `ey`. */
function shojiTexture(): Texture | null {
  const made = makeCanvas(256, 256);
  if (!made) return null;
  const ctx = made.ctx;
  const t = (n: string, o: number, a: number, r: number, l: number): void => {
    ctx.fillStyle = n;
    ctx.fillRect(o, a, r, l);
  };
  t("#512d2b", 0, 0, 256, 256);
  for (const n of [6, 131]) {
    t("#ffedc5", n, 7, 119, 194);
    t("#efcfa4", n, 7, 119, 27);
    t("#ffe2a7", n, 176, 119, 25);
    for (let o = 1; o < 6; o += 1) t("#85503a", n + o * 20 - 2, 7, 3, 194);
    for (let o = 1; o < 7; o += 1) t("#8a5140", n, 7 + o * 28 - 2, 119, 3);
    for (let o = 0; o < 9; o += 1) t(o % 2 ? "#884131" : "#763933", n + 13 * o, 209, 12, 41);
  }
  t("#391f24", 117, 120, 22, 9);
  const texture = new CanvasTexture(made.canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Vendor `r7(i)` (split@15526 L33): shopSigns material (2048 canvas atlas + shader patch).
 * Canvas drawing is performed when a DOM canvas exists; the shader patch is always applied.
 */
export function r7(target: { mats: Record<string, unknown> }): void {
  const made = makeCanvas(2048, 2048);
  let texture: Texture | null = null;
  if (made) {
    const ctx = made.ctx;
    ctx.scale(2048 / 3072, 2048 / 3072);
    // Atlas base: per-shop sign tiles (approximate paint; UV crop shader picks cells).
    ctx.fillStyle = "#fff2cb";
    ctx.fillRect(0, 0, 3072, 3072);
    SHOP_SIGNS.forEach((row, idx) => {
      const x = (idx % 6) * 512;
      const y = Math.floor(idx / 6) * 512;
      ctx.fillStyle = row[2];
      ctx.fillRect(x, y, 512, 512);
      ctx.fillStyle = row[3];
      ctx.font = row[6];
      ctx.textAlign = "center";
      ctx.fillText(row[0], x + 256, y + 240, 420);
    });
    texture = new CanvasTexture(made.canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
  }
  const material = new MeshBasicMaterial({ map: texture ?? undefined });
  material.userData.power = { value: 1 };
  material.onBeforeCompile = (shader: {
    uniforms: Record<string, unknown>;
    vertexShader: string;
  }) => {
    shader.uniforms.shopPower = material.userData.power;
    const boundsIfs = SHOP_SIGN_CROPS.map(
      ([r, l, c, d], h) =>
        `if(crop==${h}.) bounds=vec4(${[r + 4, l + 4, c - 8, d - 8].map((f) => f + ".").join(",")});`,
    ).join("\n");
    shader.vertexShader =
      `uniform float shopPower;\n` +
      shader.vertexShader.replace(
        "#include <color_vertex>",
        `
      #include <color_vertex>
      #if defined(USE_INSTANCING_COLOR) && defined(USE_MAP)
        float shop=floor(instanceColor.r*32.);
        float crop=floor(instanceColor.g*9.);
        float indexPlate=floor(instanceColor.b*100.);
        vec4 bounds=vec4(0.);
        ${boundsIfs}
        vec2 cell=vec2(mod(shop,6.),floor(shop/6.))*512.;
        if(crop>5.5){
          cell=vec2(1024.,2560.);
          if(crop==6.) bounds=vec4((shop-16.)*96.+4.,4.,88.,284.);
          if(crop==7.) bounds=vec4(mod(indexPlate,20.)*76.+3.,295.+floor(indexPlate/20.)*44.,70.,38.);
          if(crop==8.) bounds=vec4(1539.+floor(indexPlate/11.)*256.,3.+mod(indexPlate,11.)*46.,250.,40.);
        }
        vec2 p=cell+bounds.xy+bounds.zw*vec2(uv.x,1.-uv.y);
        if(abs(normal.z)<.8)p=cell+bounds.xy+vec2(1.);
        vMapUv=vec2(p.x,3072.-p.y)/3072.;
        float cloth=(crop==2.||crop==3.)?1.:0.;
        float strength=mix(shopPower,.87*exp(-3.4*max(0.,shopPower-1.)),cloth);
        if(crop==6.)strength=shopPower*shopPower;
        vColor.rgb=vec3(strength*(abs(normal.z)<.8?.46:1.));
      #endif`,
      );
  };
  target.mats.shopSigns = material;
}

/**
 * Vendor `ey(i)` (split@240046 L1145): e5 roof/landmark materials + shoji texture +
 * 4 sakura shop-sign materials (maru / kawa / onsen / books).
 */
export function ey(target: { mats: Record<string, unknown> }): void {
  for (const name of Object.keys(E5)) {
    target.mats[name] = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  }
  target.mats.shoji = new MeshLambertMaterial({ map: shojiTexture() ?? undefined });
  const signs: [string, string, string, string][] = [
    ["maru", "まるマート", "#086757", "#ff7924"],
    ["kawa", "川の駅", "#21468b", "#64c3e0"],
    ["onsen", "ゆの湯", "#c03830", "#f6be66"],
    ["books", "桜川書店", "#334463", "#ed7182"],
  ];
  for (const [name, text, bg, frame] of signs) {
    const made = makeCanvas(512, 96);
    let texture: Texture | null = null;
    if (made) {
      const ctx = made.ctx;
      ctx.fillStyle = "#fffbef";
      ctx.fillRect(0, 0, 512, 96);
      ctx.fillStyle = frame;
      ctx.fillRect(0, 0, 512, 9);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 87, 512, 9);
      ctx.font = '900 68px "Yu Gothic", "Meiryo", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(text, 256, 73);
      texture = new CanvasTexture(made.canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
    }
    target.mats[name] = new MeshBasicMaterial({ map: texture ?? undefined });
  }
}
