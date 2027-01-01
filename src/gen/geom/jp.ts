/**
 * Vendor JP geometry: `Vs` map (`wy`), `xy`=exported `S7`, `Fy`=exported `R7`, plus
 * `Ur`/`fy`/`uy`/`py`/`my`/`yy`/`gy`/`by` helpers.
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split L1163-1171 `Wi`/`nn`/`dy`/colors + `Ur` vertex-colored extractor,
 *   L1172-1175 `fy` lamp / `uy` signal / `py` fence / `my` bike builders,
 *   L1176 `n4` LCG, L1177 `gy` crown 128x128 DataTexture, L1178 `yy` palm trunk+crown,
 *   L1179 `v2` plate labels, L1180 `by` plate canvas material, L1181 `wy` geometry +
 *   material registration, L1182 `xy` jp geometry lookup, L1222-1224 `Dh`/`Gy`/`Fy`.
 *
 * JP atlas materials: split's `Uy` (jpType/jpBanner/jpScreen -> tokyo-*.webp) was stripped
 * from the split bundle, while raw L1157 (@629137) loads them optionally. The demo restores
 * the raw `Uy` material table from `public/tokyo-*.webp`; oracle `materialMetaOf` keeps
 * noMaterial for split parity (yaml: materialMeta.ts).
 *
 * License note: geometry recipes/constants and label strings from the original bundle for
 * internal alignment verification (D4); derived in part from three.js (MIT License,
 * Copyright 2010-2024 Three.js Authors). Replace before public release.
 */
// branch-justification: ①类型字面量（jpDrum/jpCap/jpRibbon/jpLogo/jpType/jpScreen/jpBanner/
//   jpTrunk/jpPlate*）是 vendor `Vs`/`Fy` 的冻结几何键；②配置化会偏离 GEOM_JP 对拍与 D6 口径。
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
  type Texture,
} from "three";
import { createRng } from "../rng";
import { atlasMaterial } from "../render/materials";
import type { AssetTextures } from "../render/loader";
import { attachAtlasRect, type ColorValue } from "./base";

const Wi = Vector3;
const nn = Math.PI;
const dy = new Wi(0, 1, 0);
const Ti = 5400441;
const cn = 2504261;
const x2 = 1581101;
const x0 = 10926790;

export type Pos3 = [number, number, number];

/** Geometry builder exposed by `Ur` (`add = addGeometry(geom,color,pos,scale,quat?)`). */
export interface UrBuilder {
  add(geometry: BufferGeometry, color: ColorValue, pos: Vector3, scale: Vector3, quat?: Quaternion): void;
  block(color: ColorValue, x: number, y: number, z: number, sx: number, sy: number, sz: number): void;
  rod(color: ColorValue, from: Pos3, to: Pos3, radius: number, radiusTop?: number): void;
  line(color: ColorValue, radius: number, ...points: Pos3[]): void;
}

/** Vendor `Ur(build)`: builds a non-indexed vertex-colored BufferGeometry from box/rod/line calls. */
function Ur(build: (b: UrBuilder) => void): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const v = new Wi();
  const color = new Color();
  const boxGeo = new BoxGeometry(1, 1, 1);
  const rodGeo = new CylinderGeometry(1, 1, 1, 6, 1, true);
  const append = (
    geometry: BufferGeometry,
    c: ColorValue,
    pos: Vector3,
    scale: Vector3,
    quat?: Quaternion,
  ): void => {
    const attr = geometry.getAttribute("position");
    const index = geometry.getIndex()!;
    color.set(c);
    for (let b = 0; b < index.count; b += 1) {
      v.fromBufferAttribute(attr, index.getX(b)).multiply(scale);
      if (quat) v.applyQuaternion(quat);
      v.add(pos);
      positions.push(v.x, v.y, v.z);
      colors.push(color.r, color.g, color.b);
    }
  };
  const block = (c: ColorValue, x: number, y: number, z: number, sx: number, sy: number, sz: number): void => {
    append(boxGeo, c, new Wi(x, y, z), new Wi(sx, sy, sz));
  };
  const rod = (c: ColorValue, from: Pos3, to: Pos3, radius: number, radiusTop: number = radius): void => {
    const a = new Wi(...from);
    const b = new Wi(...to);
    const delta = b.clone().sub(a);
    const geometry = radiusTop !== radius ? new CylinderGeometry(radiusTop / radius, 1, 1, 6, 1, true) : rodGeo;
    append(
      geometry,
      c,
      a.lerp(b, 0.5),
      new Wi(radius, delta.length(), radius),
      new Quaternion().setFromUnitVectors(dy, delta.normalize()),
    );
  };
  const line = (c: ColorValue, radius: number, ...points: Pos3[]): void => {
    for (let m = 1; m < points.length; m += 1) rod(c, points[m - 1], points[m], radius);
  };
  build({ add: append, block, rod, line });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Vendor `fy`: jpLamp. */
function fy({ block: i, rod: e, line: t }: UrBuilder): void {
  i(Ti, 0, 0.07, 0, 0.34, 0.14, 0.34);
  e(cn, [0, 0.13, 0], [0, 1.04, 0], 0.138, 0.105);
  e(Ti, [0, 0.99, 0], [0, 5.34, 0], 0.094, 0.062);
  for (const s of [0.33, 0.51]) e(16759615, [0, s, 0], [0, s + 0.081, 0], 0.141);
  for (const s of [1.01, 3.19, 4.04]) e(x0, [0, s, 0], [0, s + 0.104, 0], 0.112);
  i(cn, 0, 1.46, 0.104, 0.196, 0.53, 0.124);
  i(16117472, 0, 1.52, 0.17, 0.134, 0.2, 0.018);
  t(Ti, 0.058, [0, 5.31, 0], [0.01, 5.64, 0.16], [0.08, 5.84, 0.43], [0.4, 5.96, 0.82], [0.66, 5.96, 1.13]);
  i(Ti, 0.66, 5.96, 1.13, 0.94, 0.086, 0.11);
  for (const s of [0.24, 1.08]) {
    i(cn, s, 5.94, 1.19, 0.37, 0.157, 0.74);
    i(x0, s, 5.85, 1.19, 0.393, 0.061, 0.77);
  }
}

/** Vendor `uy`: jpSignal. */
function uy({ block: i, line: e, rod: t }: UrBuilder): void {
  e(Ti, 0.072, [0, 3.72, 0], [0.11, 4.18, 0], [0.39, 4.55, 0], [0.79, 4.78, 0], [1.2, 4.85, 0], [2.96, 4.85, 0]);
  i(Ti, 2.7, 4.72, 0, 1.35, 0.53, 0.255);
  i(x2, 2.7, 4.72, -0.132, 1.295, 0.477, 0.049);
  for (const s of [2.29, 2.7, 3.11]) {
    t(cn, [s, 4.72, -0.15], [s, 4.72, -0.23], 0.187);
    i(cn, s, 4.907, -0.246, 0.35, 0.045, 0.24);
  }
  i(Ti, 1.15, 4.79, -0.136, 1.58, 0.495, 0.073);
  t(Ti, [0, 2.89, 0], [0.34, 2.89, 0], 0.041);
  i(x2, 0.345, 2.89, 0, 0.322, 0.786, 0.223);
  for (const s of [2.716, 3.064]) i(cn, 0.345, s + 0.16, -0.165, 0.316, 0.037, 0.151);
}

/** Vendor `py`: jpFence. */
function py({ block: i, rod: e, line: t }: UrBuilder): void {
  for (const s of [-1.49, 0, 1.49]) {
    e(15266789, [s, 0, 0], [s, 0.91, 0], 0.045);
    i(13951708, s, 0.928, 0, 0.095, 0.057, 0.095);
    i(16759606, s, 0.78, 0, 0.095, 0.094, 0.096);
  }
  for (const s of [0.22, 0.89]) e(16121838, [-1.49, s, 0], [1.49, s, 0], 0.034);
  for (const s of [-0.745, 0.745]) {
    t(14675421, 0.026, [s - 0.73, 0.22, 0], [s - 0.43, 0.62, 0], [s - 0.22, 0.709, 0], [s + 0.22, 0.709, 0], [s + 0.43, 0.62, 0], [s + 0.73, 0.22, 0]);
  }
}

/** Vendor `my`: jpBike. */
function my({ add: i, block: e, line: t, rod: s }: UrBuilder): void {
  const a = new TorusGeometry(0.337, 0.026, 4, 20);
  const r = new TorusGeometry(0.309, 0.011, 3, 20);
  const l = new Wi(1, 1, 1);
  for (const h of [-0.53, 0.53]) {
    const f = new Wi(h, 0.363, 0);
    i(a, x2, f, l);
    i(r, x0, f, l);
    for (let u = 0; u < 5; u += 1) {
      const p = 0.304 * Math.cos((u * nn) / 5);
      const m = 0.304 * Math.sin((u * nn) / 5);
      s(x0, [h - p, 0.363 - m, 0], [h + p, 0.363 + m, 0], 0.005);
    }
    s(Ti, [h, 0.363, -0.052], [h, 0.363, 0.052], 0.031);
    e(16751393, h + 0.19, 0.49, 0, 0.058, 0.033, 0.018);
  }
  const c: Pos3 = [-0.049, 0.34, 0];
  const d: Pos3 = [-0.183, 0.79, 0];
  t(3775690, 0.022, [-0.53, 0.363, 0], d, c, [-0.53, 0.363, 0]);
  t(3775690, 0.027, c, [0.339, 0.71, 0], [0.317, 0.865, 0], d);
  t(Ti, 0.021, [0.53, 0.363, 0], [0.395, 0.53, 0], [0.294, 0.938, 0], [0.338, 1.042, 0]);
  t(x0, 0.017, [0.212, 1.063, -0.23], [0.338, 1.041, -0.127], [0.338, 1.041, 0.127], [0.212, 1.063, 0.23]);
  s(x0, d, [-0.212, 0.946, 0], 0.019);
  e(8276274, -0.204, 0.953, 0, 0.225, 0.067, 0.135);
  s(Ti, [-0.049, 0.34, -0.045], [-0.049, 0.34, 0.045], 0.088);
  for (const h of [-1, 1]) {
    s(cn, [-0.049, 0.34, h * 0.046], [h * 0.123 - 0.049, 0.34 + h * 0.102, h * 0.066], 0.014);
    e(x2, h * 0.123 - 0.049, 0.34 + h * 0.105, h * 0.11, 0.068, 0.026, 0.112);
    s(Ti, [-0.53, 0.363, 0], [-0.57, 0.733, h * 0.061], 0.012);
  }
  e(Ti, -0.55, 0.744, 0, 0.414, 0.028, 0.156);
  e(16660524, -0.754, 0.704, 0, 0.045, 0.061, 0.077);
  s(cn, [-0.15, 0.359, 0], [-0.254, 0.012, 0.136], 0.014);
}

/** Vendor `gy()`: jpCrown 128x128 RGBA DataTexture (deterministic LCG seed 7493). */
export function createCrownTexture(): DataTexture {
  const data = new Uint8Array(65536);
  const rng = createRng(7493);
  for (let n = 0; n < 490; n += 1) {
    const o = rng() * 2 * nn;
    const a = 56 * Math.sqrt(rng());
    const r = 128 / 2 + a * Math.cos(o);
    const l = 128 / 2 + a * Math.sin(o);
    const c = 4.3 + rng() * 5.4;
    const d = o + rng() * 2;
    const h = Math.cos(d);
    const f = Math.sin(d);
    const u = 148 + Math.floor(107 * rng());
    for (let p = Math.max(0, Math.floor(l - c)); p < Math.min(128, l + c); p += 1) {
      for (let m = Math.max(0, Math.floor(r - c)); m < Math.min(128, r + c); m += 1) {
        const g = ((m - r) * h + (p - l) * f) / c;
        const y = ((p - l) * h - (m - r) * f) / c;
        if (Math.abs(y) > 0.5 * (1 - g * g)) continue;
        const b = (p * 128 + m) * 4;
        data[b] = data[b + 1] = data[b + 2] = u;
        data[b + 3] = 255;
      }
    }
  }
  const texture = new DataTexture(data, 128, 128);
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Vendor `n4(seed)`: LCG closure (same as rng.createRng). */
function n4(seed: number): () => number {
  return createRng(seed);
}

/** Vendor `yy()`: palm trunk (Ur geometry) + crown (position/color/uv geometry), seed 19958. */
export function createJpPalm(): { trunk: BufferGeometry; crown: BufferGeometry } {
  const i = n4(19958);
  const e: number[] = [];
  const t: number[] = [];
  const s: number[] = [];
  function n(r: number, l: number, c: number, d: number, h: number, f: number): void {
    const u = new Wi(Math.cos(d), 0, Math.sin(d)).multiplyScalar(h);
    const p = new Wi(-Math.sin(d) * Math.sin(f), Math.cos(f), Math.cos(d) * Math.sin(f)).multiplyScalar(h * 0.79);
    const m = 0.54 + 0.32 * (l - 3.1) + 0.35 * i();
    for (const g of [0, 1, 2, 2, 1, 3]) {
      const y = g % 2;
      const b = g >> 1;
      const w = new Wi(r, l, c).addScaledVector(u, y ? 1 : -1).addScaledVector(p, b ? 1 : -1);
      const x = m * (b ? 1.11 : 0.63);
      e.push(w.x, w.y, w.z);
      t.push(x, x, x);
      s.push(y, b);
    }
  }
  const o = Ur(({ rod: r, block: l }) => {
    l(5328712, 0, 0.015, 0, 0.731, 0.034, 0.734);
    l(6506808, 0, 0.036, 0, 0.55, 0.024, 0.554);
    r(5586992, [0, 0, 0], [0.05, 1.87, -0.08], 0.169, 0.113);
    r(6506555, [0.05, 1.85, -0.08], [-0.13, 4.82, 0.11], 0.116, 0.035);
    for (let c = 0; c < 9; c += 1) {
      const d = c * 2.4;
      const h = c / 9;
      const f = Math.cos(d);
      const u = Math.sin(d);
      const p = 2.12 + h * 2.27;
      const m = (1.33 + i() * 0.44) * (1 - 0.55 * h * h);
      const g: Pos3 = [f * m * 0.61, p + 0.56, u * m * 0.61];
      r(5651768, [0.03 - h * 0.15, p, -0.07 + h * 0.13], g, 0.081, 0.049);
      for (const y of [-1, 1]) {
        const b = f * m - u * 0.31 * y;
        const w = u * m + f * 0.31 * y;
        const x = p + 1.07 + i() * 0.38;
        r(6702137, g, [b, x, w], 0.056, 0.022);
        const v = 0.76 + 0.39 * i();
        n(b, x, w, d + 0.56 * y, v, 0.23 + i() * 0.56);
        n(b * 0.77, x + 0.26, w * 0.77, d + 1.32, v, 0.44);
        n(b, x + 0.13, w, d + 0.23, v, 1.28);
      }
    }
    for (let c = 0; c < 7; c += 1) n(-0.1, 5.46 + c * 0.093, 0.06, c * 1.91, 1.12, c * 0.26);
  });
  const a = new BufferGeometry();
  a.setAttribute("position", new Float32BufferAttribute(e, 3));
  a.setAttribute("color", new Float32BufferAttribute(t, 3));
  a.setAttribute("uv", new Float32BufferAttribute(s, 2));
  a.computeVertexNormals();
  return { trunk: o, crown: a };
}

/** Vendor `v2`: jpPlate 4 labels (Japanese name + romaji). */
export const JP_PLATE_LABELS: readonly [string, string][] = [
  ["桜川中央", "Sakuragawa Chuo"],
  ["電気街口", "Electric Town"],
  ["中央通り", "Chuo-dori Ave."],
  ["桜川駅前", "Sakuragawa Sta."],
];

/** Vendor `by(i)`: jpPlate canvas sign material (DOM canvas; Node falls back to no map). */
export function createJpPlateMaterial(index: number): MeshBasicMaterial {
  if (typeof document === "undefined") return new MeshBasicMaterial();
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext("2d");
  let texture: Texture | null = null;
  if (ctx) {
    ctx.fillStyle = "#e6f2f5";
    ctx.fillRect(0, 0, 512, 144);
    ctx.fillStyle = "#205074";
    ctx.textAlign = "center";
    ctx.font = 'bold 71px "Yu Gothic", Meiryo, sans-serif';
    ctx.fillText(JP_PLATE_LABELS[index][0], 256, 74, 484);
    ctx.font = "bold 44px Arial,sans-serif";
    ctx.fillText(JP_PLATE_LABELS[index][1], 256, 126, 483);
    texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
  }
  return new MeshBasicMaterial({ map: texture ?? undefined });
}

// --- geometry registries ---
const Vs = new Map<string, BufferGeometry>();
let jpPlatePlane: PlaneGeometry | null = null;
let cachedDrum: CylinderGeometry | null = null;
let cachedCap: CylinderGeometry | null = null;

/** Vendor `wy` geometry part: fills `Vs` (idempotent). */
export function ensureJpGeometries(): Map<string, BufferGeometry> {
  if (Vs.size > 0) return Vs;
  const { trunk, crown } = createJpPalm();
  Vs.set("jpTrunk", trunk);
  Vs.set("jpCrown", crown);
  Vs.set("jpFence", Ur(py));
  Vs.set("jpBike", Ur(my));
  Vs.set("jpLamp", Ur(fy));
  Vs.set("jpSignal", Ur(uy));
  Vs.set("jpLens", new CircleGeometry(0.148, 12));
  const plate = new PlaneGeometry(1, 1);
  JP_PLATE_LABELS.forEach((_label, a) => Vs.set("jpPlate" + a, plate));
  return Vs;
}

/** Vendor `xy` = exported `S7`: jp geometry lookup by name (undefined if unknown). */
export function jpGeometryByName(type: string): BufferGeometry | undefined {
  ensureJpGeometries();
  return Vs.get(type);
}

export interface JpBatchLike {
  type: string;
  items: readonly ({ i: number; rect?: [number, number, number, number] })[];
}

/** Vendor `Fy` = exported `R7`: jp type -> geometry (atlasRect clones for atlas types). */
export function jpGeometryOf(batch: JpBatchLike): BufferGeometry | undefined {
  const i = batch.type;
  if (i === "jpDrum") {
    if (!cachedDrum) cachedDrum = new CylinderGeometry(1, 1, 1, 10, 1, true, 0, Math.PI / 4);
    return cachedDrum;
  }
  if (i === "jpCap") {
    if (!cachedCap) cachedCap = new CylinderGeometry(1, 1, 1, 64);
    return cachedCap;
  }
  if (i === "jpRibbon" || i === "jpLogo") {
    if (!cachedDrum) cachedDrum = new CylinderGeometry(1, 1, 1, 10, 1, true, 0, Math.PI / 4);
    return attachAtlasRect(cachedDrum, batch.items);
  }
  if (i === "jpType" || i === "jpScreen" || i === "jpBanner") {
    if (!jpPlatePlane) jpPlatePlane = new PlaneGeometry(1, 1);
    return attachAtlasRect(jpPlatePlane, batch.items);
  }
  return undefined;
}

export const R7 = jpGeometryOf;
export const S7 = jpGeometryByName;

/**
 * Vendor `wy` material part. Runs before the materials `look` loop (raw `lb` look loop precedes
 * raw `a && Uy(this)`; see `createJpAtlasMaterials` for the raw `Uy` timing).
 */
export function createJpMaterials(mats: Record<string, Material>): void {
  ensureJpGeometries();
  const e = new MeshLambertMaterial({ vertexColors: true });
  for (const t of ["jpLamp", "jpSignal", "jpFence", "jpBike", "jpTrunk"]) mats[t] = e;
  mats.jpCrown = new MeshLambertMaterial({
    vertexColors: true,
    side: DoubleSide,
    alphaTest: 0.41,
    map: createCrownTexture(),
  });
  mats.jpLens = new MeshBasicMaterial({ color: new Color().setScalar(1.73) });
  JP_PLATE_LABELS.forEach((_label, s) => {
    mats["jpPlate" + s] = createJpPlateMaterial(s);
  });
}

/**
 * Raw `Uy` jp atlas table (tokyo-*.webp + aliases), 原始快照 L1157 @629137.
 * Raw timing evidence: the `look` loop is at raw @642002, while `a && Uy(this)` is at raw
 * @644605 (after the loop), so `trim` keeps look "trim" and newly-created jp* materials have
 * no `userData.look` in the vendor. Call this only after `materials.ts` assigns look.
 */
export function createJpAtlasMaterials(mats: Record<string, Material>, textures?: AssetTextures): void {
  if (!mats.jpType) {
    for (const name of ["jpType", "jpBanner", "jpScreen"] as const) {
      mats[name] = atlasMaterial(textures?.jp?.[name]);
    }
    mats.jpRibbon = mats.jpScreen;
    mats.jpLogo = mats.jpType;
    mats.jpDrum = mats.jpCap = mats.trim;
  }
}
