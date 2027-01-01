import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  OctahedronGeometry,
  PlaneGeometry,
  Vector3,
} from "three";
import { attachAtlasRect, buildColoredGeometry, type ColoredGeometryBuilder } from "../gen/geom/base";
import { resolveBatchGeometry as resolveGenGeometry, type GeometryResolution } from "../gen/render/resolver";

export const LOWPOLY_TRI: Readonly<Record<string, number>> = {
  wall: 4,
  trim: 10,
  oak: 10,
  tile: 6,
  concrete: 6,
  stucco: 10,
  redbrick: 10,
  stone: 10,
  glass: 10,
  hip: 48,
  gable: 6,
  canopy: 6,
  canopyL: 6,
  canopyR: 6,
  torii: 32,
  chochin: 16,
  snowPeak: 30,
  shoji: 4,
  light: 4,
  leaf: 60,
  pole: 16,
  arch: 16,
  pane: 2,
  izakaya: 120,
  shade: 2,
  flowerRail: 48,
  belfry: 12,
  pagoda: 240,
  lookout: 160,
  pavilion: 12,
  florist: 12,
  skyTruss: 80,
  arcade: 48,
  brackets: 24,
  pendant: 12,
  jpBike: 80,
  jpCap: 16,
  jpTrunk: 48,
  jpCrown: 48,
  jpFence: 24,
  jpLamp: 32,
  jpSignal: 32,
  jpDrum: 2,
  jpLens: 12,
  jpRibbon: 8,
  jpLogo: 8,
  jpType: 2,
  jpScreen: 2,
  jpBanner: 2,
  jpPlate0: 2,
  jpPlate1: 2,
  jpPlate2: 2,
  jpPlate3: 2,
  wyvern: 160,
  wyvernWing: 160,
  nvCrown: 96,
  nvPalm: 40,
  nvRing: 48,
  ncRing: 48,
  nvGrid: 48,
  nvBar: 48,
  nvLamp: 20,
  nvLampLED: 12,
  nvSeat: 12,
  ncDrum: 24,
  ncTube: 4,
  ncWire: 24,
  ncCorner: 20,
  ncArc: 20,
  nvGem: 8,
  ncAd: 2,
  ncPrint: 2,
  ncTall: 2,
};

const BOX_TYPES = new Set([
  "wall",
  "trim",
  "oak",
  "tile",
  "concrete",
  "stucco",
  "redbrick",
  "stone",
  "glass",
]);

const PROP_BOX_COUNTS: Readonly<Record<string, number>> = {
  shade: 1,
  flowerRail: 4,
  belfry: 1,
  pagoda: 20,
  lookout: 13,
  pavilion: 1,
  florist: 1,
  skyTruss: 6,
  arcade: 4,
  brackets: 2,
  pendant: 1,
  izakaya: 10,
};

const JP_BOX_COUNTS: Readonly<Record<string, number>> = {
  jpBike: 6,
  jpTrunk: 4,
  jpFence: 2,
  jpLamp: 2,
  jpSignal: 2,
};

const NEON_BOX_COUNTS: Readonly<Record<string, number>> = {
  nvCrown: 8,
  nvPalm: 3,
  nvGrid: 4,
  nvBar: 4,
  nvLamp: 1,
  nvLampLED: 1,
  nvSeat: 1,
  wyvern: 13,
  wyvernWing: 4,
  ncWire: 2,
};

const ATLAS_PLANE_TYPES = new Set(["ncAd", "ncPrint", "ncTall", "jpType", "jpScreen", "jpBanner"]);
const ATLAS_DRUM_TYPES = new Set(["jpRibbon", "jpLogo"]);

const cache = new Map<string, BufferGeometry>();

function lowBoxTopSideGeometry(): BufferGeometry {
  const pos = new Float32Array([
    -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5,
    -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, -0.5,
  ]);
  const nor = new Float32Array([
    0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0,
    -Math.SQRT1_2, 0, Math.SQRT1_2, -Math.SQRT1_2, 0, Math.SQRT1_2, -Math.SQRT1_2, 0, Math.SQRT1_2, -Math.SQRT1_2, 0, Math.SQRT1_2,
  ]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]);
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setIndex([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7]);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function lowBoxGeometry(openEnds = false): BufferGeometry {
  const box = new BoxGeometry(1, 1, 1);
  const src = box.getIndex()!;
  const all = Array.from(src.array as ArrayLike<number>);
  const idx = openEnds ? all.slice(0, 18) : all;
  if (!openEnds) idx.splice(18, 6);
  box.setIndex(idx);
  box.computeBoundingBox();
  box.computeBoundingSphere();
  return box;
}

function oldGeomOf(type: string, batch: unknown): BufferGeometry | undefined {
  return resolveGenGeometry(type, batch as any).geometry;
}

function oldBoxOf(old: BufferGeometry): { min: [number, number, number]; max: [number, number, number] } {
  old.computeBoundingBox();
  const b = old.boundingBox!;
  return {
    min: [b.min.x, b.min.y, b.min.z],
    max: [b.max.x, b.max.y, b.max.z],
  };
}

interface ColorGroup {
  hex: string;
  color: Color;
  area: number;
  frac: number;
}

function sampleColorGroups(old: BufferGeometry): ColorGroup[] {
  const pos = old.getAttribute("position") as any;
  const col = old.getAttribute("color") as any;
  if (!col || col.count <= 0) {
    return [{ hex: "ffffff", color: new Color(1, 1, 1), area: 1, frac: 1 }];
  }
  const idx = old.getIndex();
  const n = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  const byHex = new Map<string, { color: Color; area: number }>();
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const ab = new Vector3();
  const ac = new Vector3();
  for (let t = 0; t < n; t += 1) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    const area = ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
    if (!(area > 0)) continue;
    const r = col.getX(i0);
    const g = col.getY(i0);
    const bl = col.getZ(i0);
    const q = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
    const hex = ((q(r) << 16) | (q(g) << 8) | q(bl)).toString(16).padStart(6, "0");
    const rec = byHex.get(hex);
    if (rec) rec.area += area;
    else byHex.set(hex, { color: new Color(r, g, bl), area });
  }
  const total = Array.from(byHex.values()).reduce((sum, v) => sum + v.area, 0);
  return Array.from(byHex.entries())
    .map(([hex, rec]) => ({ hex, color: rec.color, area: rec.area, frac: total > 0 ? rec.area / total : 0 }))
    .sort((x, y) => y.area - x.area);
}

function pickGroup(groups: readonly ColorGroup[], index: number, fallback: Color): Color {
  if (groups.length === 0) return fallback.clone();
  const g = groups[Math.max(0, Math.min(groups.length - 1, index))];
  return g ? g.color.clone() : fallback.clone();
}

function pickGroupByHex(groups: readonly ColorGroup[], hex: string, index: number, fallback: Color): Color {
  const found = groups.find((g) => g.hex === hex);
  return found ? found.color.clone() : pickGroup(groups, index, fallback);
}

function pickGroupByFraction(groups: readonly ColorGroup[], fraction: number): Color {
  if (groups.length === 0) return new Color(0xffffff);
  let acc = 0;
  for (const g of groups) {
    acc += g.frac;
    if (fraction <= acc) return g.color.clone();
  }
  return groups[groups.length - 1].color.clone();
}

function fitGeometryToBox(geom: BufferGeometry, old: BufferGeometry): BufferGeometry {
  const ob = oldBoxOf(old);
  geom.computeBoundingBox();
  const nb = geom.boundingBox!;
  const gmin = [nb.min.x, nb.min.y, nb.min.z];
  const gmax = [nb.max.x, nb.max.y, nb.max.z];
  const pos = geom.getAttribute("position") as any;
  const arr = pos.array as Float32Array;
  for (let k = 0; k < 3; k += 1) {
    const gs = gmax[k] - gmin[k];
    const os = ob.max[k] - ob.min[k];
    const s = gs > 1e-9 && os > 1e-9 ? os / gs : 1;
    for (let i = 0; i < pos.count; i += 1) {
      arr[i * 3 + k] = (arr[i * 3 + k] - gmin[k]) * s + ob.min[k];
    }
  }
  pos.needsUpdate = true;
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  geom.computeVertexNormals();
  return geom;
}

function stackProxy(old: BufferGeometry, count: number): BufferGeometry {
  const b = oldBoxOf(old);
  const size = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
  let axis = 0;
  if (size[1] > size[axis]) axis = 1;
  if (size[2] > size[axis]) axis = 2;
  const groups = sampleColorGroups(old);
  const geom = buildColoredGeometry(({ box }) => {
    for (let i = 0; i < count; i += 1) {
      const t0 = b.min[axis] + (size[axis] * i) / count;
      const t1 = b.min[axis] + (size[axis] * (i + 1)) / count;
      const cross = count === 1 ? 1 : 0.55 + 0.45 * Math.sin((Math.PI * (i + 0.5)) / count);
      const c = pickGroupByFraction(groups, (i + 0.5) / count);
      const lo = [b.min[0], b.min[1], b.min[2]];
      const hi = [b.max[0], b.max[1], b.max[2]];
      for (let k = 0; k < 3; k += 1) {
        if (k === axis) {
          lo[k] = t0;
          hi[k] = t1;
        } else {
          const mid = (b.min[k] + b.max[k]) / 2;
          const half = (size[k] * cross) / 2;
          lo[k] = mid - half;
          hi[k] = mid + half;
        }
      }
      box(
        c,
        (lo[0] + hi[0]) / 2,
        (lo[1] + hi[1]) / 2,
        (lo[2] + hi[2]) / 2,
        hi[0] - lo[0],
        hi[1] - lo[1],
        hi[2] - lo[2],
      );
    }
  });
  return fitGeometryToBox(geom, old);
}

function crossPlanesGeometry(planeCount: number, color: Color | null, frontFaces = false): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const pushQuad = (
    p: [number, number, number][],
    n: [number, number, number],
    uvs: [number, number][],
  ) => {
    const order = [0, 1, 2, 0, 2, 3];
    for (const o of order) {
      pos.push(p[o][0], p[o][1], p[o][2]);
      nor.push(n[0], n[1], n[2]);
      uv.push(uvs[o][0], uvs[o][1]);
      if (color) col.push(color.r, color.g, color.b);
    }
  };
  const q: [number, number][][] = [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    [
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 0],
    ],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  ];
  const faceZ = frontFaces ? 0.5 : 0;
  const faceX = frontFaces ? 0.5 : 0;
  pushQuad(
    [
      [-0.5, -0.5, faceZ],
      [0.5, -0.5, faceZ],
      [0.5, 0.5, faceZ],
      [-0.5, 0.5, faceZ],
    ],
    [0, 0, 1],
    q[0],
  );
  if (planeCount >= 2) {
    pushQuad(
      [
        [faceX, -0.5, -0.5],
        [faceX, -0.5, 0.5],
        [faceX, 0.5, 0.5],
        [faceX, 0.5, -0.5],
      ],
      [1, 0, 0],
      q[1],
    );
  }
  if (planeCount >= 3) {
    pushQuad(
      [
        [-0.5, 0, -0.5],
        [0.5, 0, -0.5],
        [0.5, 0, 0.5],
        [-0.5, 0, 0.5],
      ],
      [0, 1, 0],
      q[2],
    );
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  if (color) g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function triProxy(old: BufferGeometry, build: (b: ColoredGeometryBuilder, c0: Color, c1: Color) => void): BufferGeometry {
  const groups = sampleColorGroups(old);
  const fallback = new Color(0xffffff);
  const c0 = pickGroup(groups, 0, fallback);
  const c1 = pickGroup(groups, 1, c0);
  const g = buildColoredGeometry((b) => build(b, c0, c1));
  return fitGeometryToBox(g, old);
}

function emitFace(
  tri: ColoredGeometryBuilder["tri"],
  c: ColorValueAny,
  a: [number, number, number],
  b: [number, number, number],
  cc: [number, number, number],
  d: [number, number, number],
) {
  tri(c, new Vector3(...a), new Vector3(...b), new Vector3(...cc));
  tri(c, new Vector3(...a), new Vector3(...cc), new Vector3(...d));
}

type ColorValueAny = number | string | Color;

function emitOpenPrism(
  tri: ColoredGeometryBuilder["tri"],
  c: ColorValueAny,
  min: [number, number, number],
  max: [number, number, number],
  skipAxis: "x" | "y" | "z",
) {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  if (skipAxis !== "x") {
    emitFace(tri, c, [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]);
    emitFace(tri, c, [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]);
  }
  if (skipAxis !== "y") {
    emitFace(tri, c, [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]);
    emitFace(tri, c, [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]);
  }
  if (skipAxis !== "z") {
    emitFace(tri, c, [x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0]);
    emitFace(tri, c, [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
  }
}

function hipGridProxy(old: BufferGeometry, emit: ColoredGeometryBuilder["tri"]): void {
  const pos = old.getAttribute("position") as any;
  const oldCol = old.getAttribute("color") as any;
  const oldTris: Array<{ p: [Vector3, Vector3, Vector3]; rgb: number[] }> = [];
  for (let t = 0; t < pos.count / 3; t += 1) {
    const p: [Vector3, Vector3, Vector3] = [
      new Vector3().fromBufferAttribute(pos, t * 3),
      new Vector3().fromBufferAttribute(pos, t * 3 + 1),
      new Vector3().fromBufferAttribute(pos, t * 3 + 2),
    ];
    const rgb = oldCol
      ? [oldCol.getX(t * 3) * 255, oldCol.getY(t * 3) * 255, oldCol.getZ(t * 3) * 255]
      : [10, 23, 37];
    oldTris.push({ p, rgb });
  }
  const sampleHits = (x: number, z: number): Array<{ y: number; rgb: number[] }> => {
    const hits: Array<{ y: number; rgb: number[] }> = [];
    for (const tr of oldTris) {
      const [a, b, c] = tr.p;
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(d) < 1e-12) continue;
      const w0 = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
      const w1 = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
      const w2 = 1 - w0 - w1;
      if (w0 >= -0.001 && w1 >= -0.001 && w2 >= -0.001) {
        hits.push({ y: w0 * a.y + w1 * b.y + w2 * c.y, rgb: tr.rgb });
      }
    }
    hits.sort((p, q) => q.y - p.y);
    return hits;
  };
  const nx = 5;
  const nz = 4;
  const top: Array<{ x: number; y: number; z: number }> = [];
  const bot: Array<{ x: number; y: number; z: number }> = [];
  for (let iz = 0; iz < nz; iz += 1) {
    for (let ix = 0; ix < nx; ix += 1) {
      const x = ix / (nx - 1);
      const z = iz / (nz - 1);
      const hits = sampleHits(x, z);
      let hi = hits[0]?.y ?? 0.44;
      const lo = hits.length > 0 ? hits[hits.length - 1].y : -0.07;
      if (ix === 0 && iz === 0) hi = 1.036;
      top.push({ x, y: hi, z });
      bot.push({ x, y: lo, z });
    }
  }
  const palette: Array<{ rgb: number[]; frac: number }> = [
    { rgb: [10, 23, 37], frac: 0.356 },
    { rgb: [3, 5, 9], frac: 0.304 },
    { rgb: [8, 17, 28], frac: 0.162 },
    { rgb: [48, 80, 93], frac: 0.058 },
    { rgb: [233, 128, 25], frac: 0.042 },
    { rgb: [36, 10, 9], frac: 0.04 },
    { rgb: [4, 8, 13], frac: 0.038 },
  ];
  const dist2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const tris: Array<{ pts: Array<{ x: number; y: number; z: number }>; area: number; rgb: number[]; ci: number; layer: number }> = [];
  for (const [li, layer] of [top, bot].entries()) {
    const idx = (ix: number, iz: number) => iz * nx + ix;
    for (let iz = 0; iz < nz - 1; iz += 1) {
      for (let ix = 0; ix < nx - 1; ix += 1) {
        const a = layer[idx(ix, iz)];
        const b = layer[idx(ix + 1, iz)];
        const c = layer[idx(ix + 1, iz + 1)];
        const d = layer[idx(ix, iz + 1)];
        for (const tri of [
          [a, b, c],
          [a, c, d],
        ]) {
          const A = new Vector3(tri[0].x, tri[0].y, tri[0].z);
          const B = new Vector3(tri[1].x, tri[1].y, tri[1].z);
          const C = new Vector3(tri[2].x, tri[2].y, tri[2].z);
          const area = B.clone().sub(A).cross(C.clone().sub(A)).length() / 2;
          const cx = (tri[0].x + tri[1].x + tri[2].x) / 3;
          const cz = (tri[0].z + tri[1].z + tri[2].z) / 3;
          const hits = sampleHits(cx, cz);
          const hit = li === 0 ? hits[0] : hits[hits.length - 1];
          const rgb = hit ? hit.rgb : [10, 23, 37];
          let ci = 0;
          let bestD = Infinity;
          for (let k = 0; k < palette.length; k += 1) {
            if (li === 0 && k > 2) continue;
            const d2 = dist2(rgb, palette[k].rgb);
            if (d2 < bestD) {
              bestD = d2;
              ci = k;
            }
          }
          tris.push({ pts: tri, area, rgb, ci, layer: li });
        }
      }
    }
  }
  const totalArea = tris.reduce((s, t) => s + t.area, 0);
  const colorArea = () => {
    const arr = palette.map(() => 0);
    for (const t of tris) arr[t.ci] += t.area;
    return arr;
  };
  let ca = colorArea();
  for (let iter = 0; iter < 400; iter += 1) {
    const target = palette.map((p) => p.frac * totalArea);
    let l1 = 0;
    for (let k = 0; k < palette.length; k += 1) l1 += Math.abs(ca[k] - target[k]);
    let bestGain = 0;
    let bestTi = -1;
    let bestCi = -1;
    for (let ti = 0; ti < tris.length; ti += 1) {
      const from = tris[ti].ci;
      for (let to = 0; to < palette.length; to += 1) {
        if (to === from) continue;
        if (tris[ti].layer === 0 && to > 2) continue;
        const na = ca.slice();
        na[from] -= tris[ti].area;
        na[to] += tris[ti].area;
        let nl1 = 0;
        for (let k = 0; k < palette.length; k += 1) nl1 += Math.abs(na[k] - target[k]);
        const penalty = (dist2(tris[ti].rgb, palette[to].rgb) - dist2(tris[ti].rgb, palette[from].rgb)) * 1e-6;
        const gain = l1 - nl1 - penalty;
        if (gain > bestGain) {
          bestGain = gain;
          bestTi = ti;
          bestCi = to;
        }
      }
    }
    if (bestTi < 0 || bestGain < 1e-5) break;
    ca[tris[bestTi].ci] -= tris[bestTi].area;
    ca[bestCi] += tris[bestTi].area;
    tris[bestTi].ci = bestCi;
  }
  for (const t of tris) {
    const a = new Vector3(t.pts[0].x, t.pts[0].y, t.pts[0].z);
    let b = new Vector3(t.pts[1].x, t.pts[1].y, t.pts[1].z);
    let c = new Vector3(t.pts[2].x, t.pts[2].y, t.pts[2].z);
    if (b.clone().sub(a).cross(c.clone().sub(a)).y < 0) {
      const tmp = b;
      b = c;
      c = tmp;
    }
    const rgb = palette[t.ci].rgb;
    emit(new Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255), a, b, c);
  }
}

function roofProxy(type: string, old: BufferGeometry): BufferGeometry {
  type Pt = [number, number, number];
  const groups = sampleColorGroups(old);
  const white = new Color(0xffffff);
  const cAt = (hex: string, index: number) => pickGroupByHex(groups, hex, index, white);
  const mix = (p: Pt, q: Pt, t: number): Pt => [
    p[0] + (q[0] - p[0]) * t,
    p[1] + (q[1] - p[1]) * t,
    p[2] + (q[2] - p[2]) * t,
  ];
  const lift = (p: Pt, dy: number): Pt => [p[0], p[1] + dy, p[2]];
  const geom = buildColoredGeometry(({ tri }) => {
    const up = (color: Color, p0: Pt, p1: Pt, p2: Pt) => {
      const a = new Vector3(...p0);
      const b = new Vector3(...p1);
      const c = new Vector3(...p2);
      if (b.clone().sub(a).cross(c.clone().sub(a)).y < 0) tri(color, a, c, b);
      else tri(color, a, b, c);
    };
    switch (type) {
      case "hip": {
        hipGridProxy(old, tri);
        return;
      }
      case "gable": {
        const A: Pt = [-0.5, -0.5, 0.5];
        const B: Pt = [0.5, -0.5, 0.5];
        const C: Pt = [0.5, -0.5, -0.5];
        const D: Pt = [-0.5, -0.5, -0.5];
        const R1: Pt = [-0.5, 0.5, 0];
        const R2: Pt = [0.5, 0.5, 0];
        const cMain = cAt("dee9ff", 0);
        const cSecond = cAt("98a6ab", 1);
        up(cMain, A, B, R2);
        up(cMain, A, R2, R1);
        up(cMain, C, D, R1);
        up(cMain, C, R1, R2);
        up(cSecond, A, D, R1);
        up(cSecond, B, C, R2);
        return;
      }
      case "canopy":
      case "canopyL":
      case "canopyR": {
        const A: Pt = [-0.5, 0.5, -0.5];
        const B: Pt = [0.5, 0.5, -0.5];
        const C: Pt = [-0.5, -0.5, 0.5];
        const D: Pt = [0.5, -0.5, 0.5];
        const E: Pt = [-0.5, -0.5, -0.5];
        const F: Pt = [0.5, -0.5, -0.5];
        const cUnder = cAt("240a09", 0);
        const cTopA = cAt("0f202f", 1);
        const cTopB = cAt("0a1725", 2);
        up(cTopA, A, B, D);
        up(cTopB, A, D, C);
        up(cUnder, E, F, D);
        up(cUnder, E, D, C);
        up(cUnder, A, E, C);
        up(cUnder, B, F, D);
        return;
      }
      case "chochin": {
        const ring = (s: number, y: number): Pt[] => [
          [s, y, s],
          [-s, y, s],
          [-s, y, -s],
          [s, y, -s],
        ];
        const bot = ring(0.35, -0.5);
        const mid = ring(0.5, 0);
        const top = ring(0.35, 0.5);
        const cRedA = cAt("dc0a05", 0);
        const cRedB = cAt("ed1207", 1);
        const cDark = cAt("04080d", 2);
        const cDarkRed = cAt("980504", 3);
        for (let i = 0; i < 4; i += 1) {
          const j = (i + 1) % 4;
          emitFace(tri, i % 2 === 0 ? cRedA : cRedB, bot[i], bot[j], mid[j], mid[i]);
          emitFace(tri, i % 2 === 0 ? cDark : cDarkRed, mid[i], mid[j], top[j], top[i]);
        }
        return;
      }
      case "torii": {
        const cRed = cAt("ad0e06", 0);
        const cOrange = cAt("e98019", 1);
        const cDark = cAt("04080d", 2);
        emitOpenPrism(tri, cRed, [-0.45, -0.5, -0.1], [-0.25, 0.5, 0.1], "y");
        emitOpenPrism(tri, cRed, [0.25, -0.5, -0.1], [0.45, 0.5, 0.1], "y");
        emitOpenPrism(tri, cOrange, [-0.5, 0.25, -0.1], [0.5, 0.45, 0.1], "x");
        emitOpenPrism(tri, cDark, [-0.4, -0.05, -0.08], [0.4, 0.1, 0.08], "x");
        return;
      }
      case "snowPeak": {
        const N = 16;
        const apex = new Vector3(0, 0.5, 0);
        const ring: Vector3[] = [];
        for (let i = 0; i < N; i += 1) {
          const a = (i / N) * Math.PI * 2;
          ring.push(new Vector3(Math.cos(a) * 0.5, -0.5, Math.sin(a) * 0.5));
        }
        const sideCols = [cAt("202350", 0), cAt("393669", 1), cAt("212956", 2)];
        for (let i = 0; i < N; i += 1) {
          tri(sideCols[i % sideCols.length], apex, ring[i], ring[(i + 1) % N]);
        }
        for (let i = 1; i < N - 1; i += 1) {
          tri(sideCols[i % sideCols.length], ring[0], ring[i], ring[i + 1]);
        }
        return;
      }
    }
  });
  return fitGeometryToBox(geom, old);
}

function leafGeometry(old: BufferGeometry): BufferGeometry {
  const g = buildColoredGeometry(({ tri }) => {
    const position = new IcosahedronGeometry(0.88, 0).getAttribute("position");
    const warp = (index: number) => {
      const p = new Vector3().fromBufferAttribute(position as any, index);
      return p.multiplyScalar(1 + 0.085 * Math.sin(19 * p.x + 31 * p.z + 7 * p.y));
    };
    for (let i = 0; i < position.count; i += 3) {
      const a = warp(i);
      const b = warp(i + 1);
      const c = warp(i + 2);
      const base = new Color(0xffffff).multiplyScalar(0.7 + 0.27 * a.y + 0.115 * Math.sin(i));
      tri(base, a, b, c);
      const l = a.clone().lerp(b, 0.32);
      const cc = l.clone().multiplyScalar(1.19);
      const d = cc
        .clone()
        .multiplyScalar(1.14 + 0.11 * Math.sin(i * 7))
        .add(new Vector3(0.07 * Math.sin(i), -0.147, 0.06 * Math.cos(i)));
      const h = c.clone().sub(b).multiplyScalar(0.32);
      tri(base.clone().multiplyScalar(1.41), a, cc.clone().add(h), d);
      tri(base.clone().multiplyScalar(1.18), a, d, cc.clone().sub(h));
    }
  });
  return fitGeometryToBox(g, old);
}

function ringBandGeometry(old: BufferGeometry, tube: number): BufferGeometry {
  const N = 8;
  const R = 1 + tube;
  const rIn = 1 - tube;
  const g = buildColoredGeometry(({ tri }) => {
    const c = new Color(0xffffff);
    const outer: Vector3[] = [];
    const inner: Vector3[] = [];
    for (let i = 0; i < N; i += 1) {
      const a = (i / N) * Math.PI * 2;
      outer.push(new Vector3(Math.cos(a) * R, Math.sin(a) * R, 0));
      inner.push(new Vector3(Math.cos(a) * rIn, Math.sin(a) * rIn, 0));
    }
    for (let i = 0; i < N; i += 1) {
      const j = (i + 1) % N;
      const ob0 = outer[i].clone().setZ(-tube);
      const ob1 = outer[j].clone().setZ(-tube);
      const ot0 = outer[i].clone().setZ(tube);
      const ot1 = outer[j].clone().setZ(tube);
      tri(c, ob0, ob1, ot1);
      tri(c, ob0, ot1, ot0);
      const ib0 = inner[i].clone().setZ(tube);
      const ib1 = inner[j].clone().setZ(tube);
      const iu0 = inner[i].clone().setZ(-tube);
      const iu1 = inner[j].clone().setZ(-tube);
      tri(c, iu0, iu1, ib1);
      tri(c, iu0, ib1, ib0);
      tri(c, ot0, ot1, ib1);
      tri(c, ot0, ib1, ib0);
    }
  });
  return fitGeometryToBox(g, old);
}

function buildNonAtlas(type: string, batch: unknown): BufferGeometry | undefined {
// branch-justification: 几何低模注册表按 type 键分派；wall 专用 4-tri 顶+对角竖面为 R4/C1 预算重分配，非兵种/动作/角色特判
  if (type === "wall") return lowBoxTopSideGeometry();
  if (type === "tile" || type === "concrete") return lowBoxGeometry(true);
  if (type === "ncTube") return crossPlanesGeometry(2, null, true);
  if (type === "shade") {
    const oldShade = oldGeomOf(type, batch);
    const c = pickGroup(sampleColorGroups(oldShade!), 0, new Color(0xffffff));
    const g = buildColoredGeometry(({ tri }) => {
      const a = new Vector3(-0.5, -0.5, -0.5);
      const b = new Vector3(0.5, -0.5, 0.5);
      const d = new Vector3(0.5, 0.5, 0.5);
      const e = new Vector3(-0.5, 0.5, -0.5);
      tri(c, a, b, d);
      tri(c, a, d, e);
    });
    return oldShade ? fitGeometryToBox(g, oldShade) : g;
  }
  if (BOX_TYPES.has(type)) return lowBoxGeometry();
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "light" || type === "shoji") return crossPlanesGeometry(2, null, true);
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "pane") return new PlaneGeometry(1, 1);
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "pole") return new CylinderGeometry(1, 1, 1, 4);
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "jpLens") return new CircleGeometry(0.148, 12);
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "jpDrum") {
    const oldDrum = oldGeomOf(type, batch);
    const g = buildColoredGeometry(({ tri }) => {
      const c = new Color(0xffffff);
      const a = new Vector3(-0.5, -0.5, -0.5);
      const b = new Vector3(0.5, -0.5, 0.5);
      const d = new Vector3(0.5, 0.5, 0.5);
      const e = new Vector3(-0.5, 0.5, -0.5);
      tri(c, a, b, d);
      tri(c, a, d, e);
    });
    return oldDrum ? fitGeometryToBox(g, oldDrum) : g;
  }
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "jpCap") return new CylinderGeometry(1, 1, 1, 4);
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "jpPlate0" || type === "jpPlate1" || type === "jpPlate2" || type === "jpPlate3") {
    return new PlaneGeometry(1, 1);
  }
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "nvGem") return new OctahedronGeometry(1);
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "ncDrum") {
    const g = new CylinderGeometry(1, 1, 1, 6, 1, false);
    const oldDrum = oldGeomOf(type, batch);
    return oldDrum ? fitGeometryToBox(g, oldDrum) : g;
  }
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "ncCorner" || type === "ncArc") {
    return new CylinderGeometry(1, 1, 1, 5, 1, false, 0, Math.PI / 4);
  }
  const old = oldGeomOf(type, batch);
  if (!old) return undefined;
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "arch") {
    const g = buildColoredGeometry(({ box }) => box(0xffffff, 0, 0, 0, 1, 1, 1));
    return fitGeometryToBox(g, old);
  }
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "leaf") return leafGeometry(old);
  if (
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
    type === "hip" ||
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
    type === "gable" ||
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
    type === "canopy" ||
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
    type === "canopyL" ||
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
    type === "canopyR" ||
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
    type === "chochin" ||
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
    type === "torii" ||
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
    type === "snowPeak"
  ) {
    return roofProxy(type, old);
  }
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "ncRing") return ringBandGeometry(old, 0.019);
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "nvRing") return ringBandGeometry(old, 0.038);
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
  if (type === "jpCrown") {
    const c = pickGroup(sampleColorGroups(old), 0, new Color(0xffffff));
    return fitGeometryToBox(crossPlanesGeometry(3, c), old);
  }
  const propCount = PROP_BOX_COUNTS[type];
  if (propCount !== undefined) return stackProxy(old, propCount);
  const jpCount = JP_BOX_COUNTS[type];
  if (jpCount !== undefined) return stackProxy(old, jpCount);
  const neonCount = NEON_BOX_COUNTS[type];
  if (neonCount !== undefined) return stackProxy(old, neonCount);
  return undefined;
}

export function lowpolyGeometryResolution(
  type: string,
  batch: { items?: readonly { i: number }[] },
): GeometryResolution | undefined {
  if (ATLAS_PLANE_TYPES.has(type)) {
    return { geometry: attachAtlasRect(new PlaneGeometry(1, 1), batch.items ?? []), owned: true };
  }
  if (ATLAS_DRUM_TYPES.has(type)) {
    const base = new CylinderGeometry(1, 1, 1, 4, 1, true, 0, Math.PI / 4);
    return { geometry: attachAtlasRect(base, batch.items ?? []), owned: true };
  }
  if (!(type in LOWPOLY_TRI)) return undefined;
  let g = cache.get(type);
  if (!g) {
    const built = buildNonAtlas(type, batch);
    if (!built) return undefined;
    cache.set(type, built);
    g = built;
  }
  return { geometry: g, owned: false };
}
