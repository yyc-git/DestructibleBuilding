/**
 * Canvas atlas UV rect tables.
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split L1065-1066 `oi`/`Wn`; L1119 w1 -> extracted as NEON_SIGN_RECTS (styles.ts);
 *   L1120 yf, L1121 qr, L1122 Rc, L1123 Or; L1225 Ga, L1226 Fr, L1227 In, L1228 t1,
 *   L1229 Hy, L1230 qh, L1231 Vy, L1232 Zy, L1233 Ky.
 * License note: atlas rect data extracted from the original bundle for internal
 * alignment verification (D4); replace before public release.
 */
import { NEON_SIGN_RECTS } from "../data/styles";

export type Rect = [number, number, number, number];

/** Vendor `oi(x, y, w, h, atlasW=2048, atlasH=1024, pad=3)`: UV rect on a canvas atlas. */
export function oi(
  x: number,
  y: number,
  w: number,
  h: number,
  atlasW = 2048,
  atlasH = 1024,
  pad = 3,
): Rect {
  return [(x + pad) / atlasW, 1 - (y + h - pad) / atlasH, (w - pad * 2) / atlasW, (h - pad * 2) / atlasH];
}

/** Vendor `Wn(rect, n, o, a, r)`: sub-rect of an atlas rect. */
export function Wn([i, e, t, s]: Rect, n: number, o: number, a: number, r: number): Rect {
  return [i + (t * n) / a, e + (s * o) / r, t / a, s / r];
}

/** Vendor `Ga` (16 jpType cells). */
export const Ga: Rect[] = Array.from({ length: 16 }, (_i, e) => oi(e * 128, 0, 128, 512));
/** Vendor `Fr` (12 jpType cells). */
export const Fr: Rect[] = Array.from({ length: 12 }, (_i, e) => oi((e % 4) * 512, 512 + 96 * Math.floor(e / 4), 512, 96));
/** Vendor `In` (8 jpBanner cells). */
export const In: Rect[] = Array.from({ length: 8 }, (_i, e) => oi((e % 4) * 222, Math.floor(e / 4) * 887, 222, 887, 887, 1774, 4));
/** Vendor `t1` (4 jpScreen cells). */
export const t1: Rect[] = Array.from({ length: 4 }, (_i, e) => oi((e % 2) * 627, Math.floor(e / 2) * 627, 627, 627, 1254, 1254, 5));
export const Hy = oi(288, 800, 460, 224);
export const qh = oi(748, 800, 524, 224);
export const Vy = oi(1722, 800, 326, 224);
export const Zy = oi(1272, 800, 450, 224);
export const Ky: Rect[] = [oi(0, 800, 144, 224), oi(144, 800, 144, 224)];

/** Vendor `w1` (12 neon sign cells; extracted as NEON_SIGN_RECTS). */
export const w1: Rect[] = NEON_SIGN_RECTS;
/** Vendor `yf` (16 neon print cells). */
export const yf: Rect[] = Array.from({ length: 16 }, (_i, e) => oi(e * 128, 512, 128, 512, 2048, 1536, 3));
/** Vendor `qr` (4 neon ad cells). */
export const qr: Rect[] = Array.from({ length: 4 }, (_i, e) => oi(e * 512, 1024, 512, 512, 2048, 1536, 3));
/** Vendor `Rc` (9 neon ad cells). */
export const Rc: Rect[] = Array.from({ length: 9 }, (_i, e) => oi((e % 3) * 418, Math.floor(e / 3) * 418, 418, 418, 1254, 1254, 5));
/** Vendor `Or` (4 neon tall cells). */
export const Or: Rect[] = Array.from({ length: 4 }, (_i, e) => oi(e * 443.5, 0, 443.5, 887, 1774, 887, 5));
