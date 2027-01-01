/**
 * Vendor-aligned rubble physics / pools (`hm`, Phase 3a).
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split pretty L6386-7260 (`am` live limit, `zh` fragment layout, `lm` pool capacities,
 *   `Sh` instanced pool, `Mh` brick geometry rework, `hm` class: load/impact/sag/fracture/
 *   split/flecks/throw/floor/settle/collapse/tick/draw/clear/stats).
 *
 * 说明：`load()` 用 three r159 自带 GLTFLoader 读 `./rubble.glb`（node 侧可注入
 *   `opts.loadScene` 或在无 DOM 环境下捕获异常，物理数学不依赖贴图）。
 *   几何形状（砖/玻璃/碎屑等）来自 glb 的 7 个 mesh + 2 个程序化形状（chip/glass）。
 */
// branch-justification: ①`zh`/`lm`/`tf` 的 part kind 与碎块 kind（wall/slab/roof/prop/ramp/
//   ped/car/beam/chip/glass…）是 vendor `hm` 冻结的物理/池分支标签，必须字面量才能逐行对齐
//   M2 与 rubble 行为；②配置化会让 destroy-oracle 与池容量表失去锚点。
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  TetrahedronGeometry,
  TorusGeometry,
  Vector3,
  type Texture,
} from "three";
import { patchMaterial } from "../render/materials";
import { moundHeight as wa } from "./city";

// Lazy CJS require (webpack/Node only — keeps jest from parsing three's ESM examples at module load).
declare const require: (id: string) => any;
function loadGltfLoader(): any {
  return require("three/examples/jsm/loaders/GLTFLoader.js");
}

const PI = Math.PI;
const Re = Math.random;
const tt = (): number => Re() * 2 - 1;
const smoothstep = (x: number, min: number, max: number): number => {
  if (x <= min) return 0;
  if (x >= max) return 1;
  x = (x - min) / (max - min);
  return x * x * (3 - 2 * x);
};
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

const oa = new Object3D();
const wh = new Matrix4().makeScale(0, 0, 0);
const nm = new Matrix4();
const om = new Vector3();

/** Vendor `am`: live rubble cap. */
export const RUBBLE_LIVE_LIMIT = 6200;

const vh = [10325885, 15326141, 12423539, 8358293, 5660530].map((i) => new Color(i));
const zc = [7001595, 12514557, 5871285, 14544891].map((i) => new Color(i));

function hi(i: number, e: number): number {
  const t = Math.sin(i * 34.2719 + e * 17.618) * 43758.5453;
  return t - Math.floor(t);
}

const tf: (number[] | null)[] = [
  [5, 6, 7, 8],
  null,
  [0, 1, 2, 3],
  [1, 4, 6, 7],
  [5, 6, 7, 8],
  null,
  [0, 2, 4, 7],
  [5, 6, 8, 7],
];
const rm = [12802870, 10567210, 11952184, 8401706, 13138256, 14929586, 12822668, 11635301, 14010290].map(
  (i) => new Color(i),
);
const kh = (block: any): boolean => {
  const row = tf[block.style];
  return row != null && row[0] < 5;
};

function Mh(input: any, flipped: boolean): BufferGeometry {
  const t = input.attributes.position;
  const s: number[] = [];
  const n: number[] = [];
  const o: number[] = [];
  const a = new Color(16777215);
  const r = new Color(7630699);
  const l = (y: any): number => (flipped ? y.y + 0.24 * y.z : y.z - 0.35 * y.y);
  const c = (y: any): any => {
    const b = flipped ? 0.5 - y.x : 0.5 + y.x;
    const w = Math.max(0, 1 - Math.abs(l(y)) * 4.7);
    y.x += (flipped ? 1 : -1) * b * b * (0.085 + 0.39 * y.y + 0.24 * y.z + 0.198 * w);
    if (flipped) y.y *= 0.66;
    return y;
  };
  function d(y: any, b: any, w: any, x: Color, v: number): void {
    for (const M of [y, b, w]) {
      s.push(M.x, M.y, M.z);
      o.push(x === r ? 1 : 0, 0);
      const C = v * (0.88 + 0.57 * M.y);
      n.push(x.r * C, x.g * C, x.b * C);
    }
  }
  for (let y = 0; y < t.count; y += 3) {
    const b = [0, 1, 2].map((x) => new Vector3().fromBufferAttribute(t, y + x));
    const w = b.every((x) => (flipped ? x.x < -0.42 : x.x > 0.42));
    for (const x of [-1, 1]) {
      const v: any[] = [];
      for (let C = 0; C < 3; C += 1) {
        const z = b[C];
        const k = b[(C + 1) % 3];
        const A = x * l(z);
        const T = x * l(k);
        if (A >= 0) v.push(c(z.clone()));
        if (A * T < 0) v.push(c(z.clone().lerp(k, A / (A - T))));
      }
      const M = w ? 0.65 + hi(y, x) * 0.95 : 0.93 + hi(y, 3) * 0.12;
      for (let C = 2; C < v.length; C += 1) d(v[0], v[C - 1], v[C], a, M);
    }
  }
  const h = flipped ? 0.196 : 0.175;
  const u = (
    flipped
      ? [
          [-0.3, -0.23],
          [0.22, -0.23],
          [0.14, -0.15],
          [0.02, -0.15],
          [-0.15, -0.027],
          [-0.21, -0.01],
        ]
      : [
          [-0.44, -0.196],
          [0.11, -0.196],
          [0.21, -0.05],
          [0.12, 0.038],
          [0.26, 0.196],
          [-0.38, 0.196],
        ]
  )
    .map(([y, b]) => new Vector3(y, h - 0.02, b))
    .reverse();
  const p = u.map((y, b) => new Vector3(y.x * 0.96, h + 0.021 + hi(b, 7) * 0.031, y.z * 0.98));
  const m = new Vector3(flipped ? -0.094 : 0, h + 0.048, flipped ? -0.153 : 0);
  for (let y = 0; y < p.length; y += 1) {
    const b = (y + 1) % p.length;
    d(u[y], u[b], p[b], r, 0.62);
    d(u[y], p[b], p[y], r, 0.75);
    d(m, p[y], p[b], r, 0.91 + 0.26 * hi(y, 8));
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(s, 3));
  g.setAttribute("color", new Float32BufferAttribute(n, 3));
  g.setAttribute("uv", new Float32BufferAttribute(o, 2));
  g.computeVertexNormals();
  return g;
}

function il(i: number, e: number, t: boolean): { x: number; z: number; span: number; glass: boolean }[] {
  const s: { x: number; z: number; span: number; glass: boolean }[] = [];
  for (let n = 0; n < i; n += 1) {
    for (let o = 0; o < e; o += 1) {
      const a = (n + 0.24 + hi(n, o + 3) * 0.52) / i - 0.5;
      const r = (o + 0.24 + hi(n, o + 8) * 0.52) / e - 0.5;
      s.push({ x: a, z: r, span: (0.92 + hi(n + 8, o) * 0.33) / i, glass: t && o === 1 });
    }
  }
  return s;
}

const zh = {
  wall: il(3, 3, true),
  slab: il(3, 2, false),
  roof: il(2, 2, false),
  other: il(2, 1, false),
};

/** Vendor `lm`: 15 instanced pool capacities. */
export const RUBBLE_CAPACITIES: Record<string, number> = {
  brick: 1200,
  brick2: 1100,
  concrete: 1500,
  concrete2: 1200,
  slab: 880,
  slab2: 780,
  chip: 3600,
  glass: 1350,
  beam: 460,
  metal: 440,
  tyre: 160,
  slabHero: 96,
  brickHero: 48,
  concreteHero: 110,
  pile: 245,
};
const lm = RUBBLE_CAPACITIES;
const cm = ["slabHero", "brickHero", "concreteHero"];
const sl = {
  tyre: new Color(2368564),
  metal: new Color(3556444),
  beam: new Color(5530229),
};

function Sc(i: number, e: number, t: number, s: number, n: number, o: number, a: number, r: number, l: number): Matrix4 {
  oa.position.set(i, e, t);
  oa.rotation.set(s, n, o, "YXZ");
  oa.scale.set(a, r, l);
  oa.updateMatrix();
  return oa.matrix;
}

export interface RubbleOptions {
  /** Optional scene provider (node tests / static glb parse). */
  loadScene?: () => Promise<any>;
  /** Optional explicit geometries map (bypasses GLTFLoader; node tests). */
  geometries?: Record<string, any>;
  /** URL of rubble.glb in browser. */
  url?: string;
}

/** Load + normalize rubble.glb geometry map (shared by host Rubble and unified RubbleLayer). */
export async function loadRubbleGeometries(options: RubbleOptions = {}): Promise<Record<string, any>> {
  const geo: Record<string, any> = {};
  let scene: any;
  if (options.geometries) {
    for (const [k, v] of Object.entries(options.geometries)) geo[k] = v;
  } else {
    if (options.loadScene) {
      scene = await options.loadScene();
    } else {
      const res = await fetch(options.url ?? "./rubble.glb");
      const buf = await res.arrayBuffer();
      const { GLTFLoader } = loadGltfLoader();
      const gltf = await new GLTFLoader().parseAsync(buf, "");
      scene = gltf.scene;
    }
    scene?.traverse?.((s: any) => {
      if (s.isMesh) geo[s.name] = s.geometry;
    });
  }
  if (geo.brick) geo.brick = Mh(geo.brick, false);
  if (geo.brick2) geo.brick2 = Mh(geo.brick2, true);
  if (!geo.glass) geo.glass = new TetrahedronGeometry(0.62);
  if (!geo.chip) geo.chip = new DodecahedronGeometry(0.58);
  if (!geo.beam) geo.beam = new BoxGeometry(1, 0.14, 0.17);
  if (!geo.metal) geo.metal = new BoxGeometry(1, 0.095, 0.56);
  if (!geo.tyre) geo.tyre = new TorusGeometry(0.37, 0.135, 6, 12).rotateX(-PI / 2);
  if (geo.glass && !geo.glass.attributes) geo.glass = new TetrahedronGeometry(0.62);
  return geo;
}

export function rubbleGeometryThickness(geometry: any): number {
  geometry?.computeBoundingBox?.();
  return (geometry?.boundingBox?.getSize?.(new Vector3())?.y ?? 0) * 0.5;
}

export function createRubbleMaterial(kind: string, geometry: any): MeshLambertMaterial {
  const a: any = new MeshLambertMaterial({ vertexColors: !!geometry.attributes?.color, flatShading: true });
  if (kind === "glass") a.emissive?.set(3232881);
  else patchMaterial(a);
  if (kind === "brick" || kind === "brick2") {
    const c = a.onBeforeCompile;
    a.customProgramCacheKey = (): string => "cel_broken_brick";
    a.onBeforeCompile = (d: any): void => {
      c(d);
      d.vertexShader = d.vertexShader.replace(
        "#include <color_vertex>",
        `#include <color_vertex>
if(uv.x>.5)vColor.rgb=color.rgb;`,
      );
    };
  }
  return a;
}

class Sh {
  mesh: InstancedMesh;
  limit: number;
  index = 0;
  pending = false;
  private dirtySlots = new Set<number>();
  owners = new Map<string, Set<number>>();
  slotOwner: (string | null)[] = [];

  constructor(parent: any, geometry: BufferGeometry, material: any, limit: number) {
    const mesh = new InstancedMesh(geometry, material, limit);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, new Color(16777215));
    mesh.instanceColor?.setUsage(DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.mesh = mesh;
    this.limit = limit;
    parent.add(mesh);
  }

  put(matrix: Matrix4, color: Color, ownerKey?: string): number {
    const s = this.mesh;
    const n = this.index++ % this.limit;
    const prev = this.slotOwner[n] ?? null;
    if (prev !== null) {
      const prevSet = this.owners.get(prev);
      if (prevSet) {
        prevSet.delete(n);
        if (prevSet.size === 0) this.owners.delete(prev);
      }
    }
    s.setMatrixAt(n, matrix);
    s.setColorAt(n, color);
    s.count = Math.min(this.limit, this.index);
    if (ownerKey) {
      this.slotOwner[n] = ownerKey;
      let set = this.owners.get(ownerKey);
      if (!set) {
        set = new Set<number>();
        this.owners.set(ownerKey, set);
      }
      set.add(n);
    } else {
      this.slotOwner[n] = null;
    }
    this.dirtySlots.add(n);
    this.pending = true;
    return n;
  }

  removeOwner(key: string): number {
    const set = this.owners.get(key);
    if (!set || set.size === 0) return 0;
    const count = set.size;
    for (const n of set) {
      this.mesh.setMatrixAt(n, wh);
      this.slotOwner[n] = null;
      this.dirtySlots.add(n);
    }
    this.owners.delete(key);
    this.pending = true;
    return count;
  }

  flush(): void {
    if (!this.pending) return;
    const e = this.mesh;
    const slots = [...this.dirtySlots].sort((a, b) => a - b);
    const addRanges = (attr: any, itemSize: number): void => {
      if (!attr) return;
      if (slots.length === 0) {
        attr.addUpdateRange?.(0, e.count * itemSize);
        attr.needsUpdate = true;
        return;
      }
      let start = slots[0];
      let prev = start;
      for (let i = 1; i < slots.length; i += 1) {
        const s = slots[i];
        if (s === prev + 1) {
          prev = s;
          continue;
        }
        attr.addUpdateRange?.(start * itemSize, (prev - start + 1) * itemSize);
        start = s;
        prev = s;
      }
      attr.addUpdateRange?.(start * itemSize, (prev - start + 1) * itemSize);
      attr.needsUpdate = true;
    };
    addRanges(e.instanceMatrix, 16);
    addRanges(e.instanceColor, 3);
    this.dirtySlots.clear();
    this.pending = false;
  }

  reset(): void {
    this.index = 0;
    this.mesh.count = 0;
    this.owners.clear();
    this.slotOwner.length = 0;
    this.dirtySlots.clear();
  }
}

export class Rubble {
  fx: any;
  city: any;
  liveLimit = RUBBLE_LIVE_LIMIT;
  live: any[] = [];
  clusters: any[] = [];
  mounds = new Map<any, Mesh>();
  slumping = new Map<any, { t: number; angle: number; mat: Matrix4 }>();
  slid = new Map<any, number>();
  lodged = new Map<any, any[]>();
  group = new Group();
  solid: Record<string, Sh> = {};
  moving: Record<string, Sh> = {};
  thickness: Record<string, number> = {};
  intensity = 1;
  spawned = 0;
  bounces = 0;
  peak = 0;
  origin = new Vector3();
  radius = 0;
  blastTime = 0;
  nextDust = 0;
  siteMat: MeshLambertMaterial;
  ready: Promise<any>;
  loadError: string | null = null;
  private options: RubbleOptions;

  constructor(fx: any, city?: any, opts: RubbleOptions = {}) {
    this.fx = fx;
    this.city = city ?? fx?.rubble?.city ?? {};
    this.options = opts;
    fx?.group?.add?.(this.group);
    this.resetCounters();
    this.siteMat = new MeshLambertMaterial({
      map: this.city?.mats?.rubble?.map as Texture | undefined,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    patchMaterial(this.siteMat);
    this.ready = this.load().catch((err: unknown) => {
      this.loadError = err instanceof Error ? err.message : String(err);
      return false;
    });
  }

  resetCounters(): void {
    this.spawned = 0;
    this.bounces = 0;
    this.peak = 0;
  }

  async load(): Promise<boolean> {
    const geo = await loadRubbleGeometries(this.options);
    for (const [s, n] of Object.entries(lm)) {
      const o = geo[s];
      if (!o) throw new Error("Missing rubble mesh " + s);
      this.thickness[s] = rubbleGeometryThickness(o);
      const a = createRubbleMaterial(s, o);
      const r = (this.moving[s] = new Sh(this.group, o, a, n));
      const l = (this.solid[s] = new Sh(this.group, o, a, n));
      r.mesh.name = "air_" + s;
      l.mesh.name = "fallen_" + s;
      if (s === "glass" || s === "chip") {
        r.mesh.castShadow = false;
        l.mesh.castShadow = false;
      }
    }
    return true;
  }

  stats(): Record<string, number> {
    return {
      active: this.live.length,
      clusters: this.clusters.length,
      settled: Object.values(this.solid).reduce((e, t) => e + t.mesh.count, 0),
      mounds: this.mounds.size,
      sagging: this.slumping.size,
      spawned: this.spawned,
      peak: this.peak,
      bounces: this.bounces,
    };
  }

  impact(point: Pick<Vector3, "x" | "y" | "z">, radius: number): void {
    this.origin.copy(point as Vector3);
    this.radius = radius;
    this.blastTime = 0.13;
    for (const s of this.live) {
      const n = s.x - point.x;
      const o = s.z - point.z;
      const a = Math.hypot(n, o);
      if (a < radius && s.y < 3.5 && a > 0.1) {
        const r = (1 - a / radius) * 6;
        s.vx += (r * n) / a;
        s.vz += (r * o) / a;
        s.vy += r;
        s.hits = 0;
      }
    }
  }

  sag(e: number): void {
    for (const t of this.city.blocks ?? []) {
      if (!t) continue;
      if (t.failed === Number.POSITIVE_INFINITY || t.failed === this.slid.get(t)) continue;
      this.slid.set(t, t.failed);
      const s = (t.layers[t.failed] ?? []).filter((r: any) => r.kind === "wall" && r.dead);
      const n = s.reduce((r: number, l: any) => r + l.x - t.x, 0);
      const o = s.reduce((r: number, l: any) => r + l.z - t.z, 0);
      const a = n * n + o * o > 4 ? Math.atan2(n, o) : hi(t.x, t.z) * 2 * PI;
      if (!this.slumping.has(t)) this.slumping.set(t, { t: 0, angle: a, mat: new Matrix4() });
    }
    for (const [t, s] of this.slumping) {
      s.t += e;
      const n = Math.min(9 * s.t * s.t, (t.floors - t.failed + 0.5) * 3.6);
      const o = Math.min(0.34, n * 0.028);
      const a = Math.sin(s.angle);
      const r = Math.cos(s.angle);
      const l = t.failed * 3.6;
      s.mat.makeRotationFromEuler(oa.rotation.set(r * o, o * 0.18, -a * o, "YXZ"));
      s.mat.setPosition(t.x + n * a * 0.12, l - n, t.z + n * r * 0.12);
      s.mat.multiply(new Matrix4().makeTranslation(-t.x, -l, -t.z));
      if (!t.parts.some((c: any) => !c.dead && c.f >= t.failed && c.kind !== "prop")) this.slumping.delete(t);
    }
  }

  fracture(e: any, t: boolean): void {
    if (e.kind === "ped") return;
    const s = this.lodged.get(e);
    if (s) {
      for (const { s: w, batch: x, slot: v, serial: M } of s) {
        if (x.index - M >= x.limit) continue;
        x.mesh.setMatrixAt(v, wh);
        x.pending = true;
        this.throw(w.kind, w.x, w.y, w.z, w.c, w.s, w.sy / w.s, w.sz / w.s, 0, 0, 0.08, true, true);
      }
      this.lodged.delete(e);
    }
    const n =
      e.b && e.f >= e.b.failed && e.kind !== "prop" ? this.slumping.get(e.b)?.mat ?? null : null;
    const o = om.set(0, 0, 0);
    if (n) {
      o.copy(e as Vector3).applyMatrix4(n).sub(e as Vector3);
    }
    const a = e.kind === "wall";
    const r = e.kind === "slab";
    const l = e.kind === "roof";
    const c = this.blastTime > 0 && !t;
    const d = c ? this.origin : e.b || e;
    const h = e.x - d.x;
    const f = e.z - d.z;
    const u = Math.max(0.5, Math.hypot(h, f));
    const p = c ? clamp(1.4 - u / Math.max(1, this.radius), 0.36, 1.22) : 0.33;
    const m = h / u;
    const g = f / u;
    const y = c && this.radius < 2.8;
    if ((a || r || l) && e.y + o.y > 1.05 && !y && this.clusters.length < 1350) {
      const w = e.b;
      const x = w.x + Math.floor((e.x - w.x + 9) / 6) * 6 - 6;
      const v = w.z + Math.floor((e.z - w.z + 9) / 6) * 6 - 6;
      const M = hi(x + e.f * 7, v);
      const C = t ? 0.23 + M * 0.32 : 0.12 + 0.19 * M;
      const z = Math.min(C, Math.sqrt(Math.max(0.1, e.y + o.y - 0.5) / 17));
      this.clusters.push({
        part: e,
        fall: t,
        nx: m,
        nz: g,
        blast: p,
        age: z,
        t: 0,
        cx: x + o.x,
        cz: v + o.z,
        ox: o.x,
        oy: o.y,
        oz: o.z,
        frame: n?.clone(),
        angle: (M - 0.5) * (t ? 1.1 : 0.68),
        push: (t ? 1.1 : 3.5) * p,
      });
      if (a) this.flecks(e, 7, m, g, p, true, o.x, o.y, o.z);
    } else {
      this.split(e, t, m, g, p, o.x, o.y, o.z);
    }
  }

  split(e: any, t: boolean, s: number, n: number, o: number, a: number, r: number, l: number): void {
    const c = e.x + a;
    const d = Math.max(0.24, e.y + r);
    const h = e.z + l;
    if (e.kind === "car") {
      this.fx.cloud?.(new Vector3(c, d, h), 3.9, 6906995);
      this.fx.audio?.play?.("car", { x: c, y: d, z: h });
      this.fx.audio?.play?.("glass", { x: c, y: d, z: h }, { delay: 0.09, gain: 0.76 });
      const E = Re() < 0.5 ? -1 : 1;
      const L = e.along ? 0 : E;
      const B = e.along ? E : 0;
      this.throw("tyre", c + L, 0.51, h + B, sl.tyre, 0.73, 1.3, 1, L, B, 0.85, false, true);
      for (let S = 0; S < 30; S += 1) {
        const P = S % 3 === 0;
        const N = S % 4 === 0 || S === 2;
        this.throw(
          P ? "glass" : N ? "metal" : "chip",
          c + tt() * 0.8,
          d + Re(),
          h + tt() * 0.8,
          P ? zc[S % 4] : (N && e.paint) || sl.metal,
          0.13 + Re() * (N ? 0.74 : 0.23),
          1,
          1,
          s,
          n,
          o * 0.89,
          false,
          N || (P && S % 2 === 0),
        );
      }
      return;
    }
    if (this.live.length >= this.liveLimit && this.clusters.length > 50) return;
    const f = e.kind === "wall";
    const u = e.kind === "slab";
    const p = e.kind === "prop";
    const m = e.kind === "roof";
    const g = f || u || m;
    const y: Color = e.tide?.shade || e.items?.[0]?.c || vh[1];
    const b = f && tf[e.b.style];
    const w = (zh as Record<string, any>)[e.kind] || zh.other;
    const x = e.w > e.d;
    const v = !!b && !t && this.live.length < this.liveLimit * 0.58 && this.clusters.length < 140;
    let M = e.id % 4;
    for (const E of w) {
      const L = E.glass;
      const B = c + (f && !x ? tt() * 0.08 : E.x * e.w);
      const S = h + (f ? (x ? tt() * 0.08 : E.x * e.d) : E.z * e.d);
      const P = Math.max(0.25, d + (f ? E.z * e.h : tt() * e.h * 0.3));
      if (b && !L) {
        for (let H = 0; H < (v ? 2 : 1); H += 1) {
          const O = b[M++ % 4];
          const D = (H ? 0.36 : 0.61) + Re() * (H ? 0.24 : 0.28);
          const V = v ? (H ? 0.29 : -0.22) : 0;
          const K = v ? H : Re() < 0.43;
          const U = this.throw(
            K ? "brick2" : "brick",
            B + (x ? V : 0),
            P + 0.1 * H,
            S + (x ? 0 : V),
            rm[O],
            D,
            0.77 + Re() * 0.22,
            0.82 + Re() * 0.21,
            s,
            n,
            o * (H ? 0.58 : 0.85),
            t,
            true,
          );
          if (!U) break;
          U.ry = (x ? 0 : PI * 0.5) + tt() * 0.26;
          U.rx *= 0.17;
          U.rz *= 0.17;
          if (H) {
            U.vx = U.vx * 0.28 + (x ? 0 : Math.sign(e.x - e.b.x) * 1.62);
            U.vz = U.vz * 0.28 + (x ? Math.sign(e.z - e.b.z) * 1.62 : 0);
          }
        }
        continue;
      }
      const N = L
        ? "glass"
        : f
          ? "concrete"
          : u
            ? "slab"
            : m
              ? "concrete"
              : p
                ? "beam"
                : e.kind === "ramp"
                  ? "concrete"
                  : "chip";
      const j =
        ((N as string) === "brick" || N === "slab" || N === "concrete") && Re() < 0.46 ? N + "2" : N;
      const q = g
        ? clamp(
            E.span * (f ? 3 : Math.max(e.w, e.d)) * (0.55 + Re() * 0.81),
            0.42,
            2.22,
          )
        : 0.28 + Re() * 0.62;
      const R = L
        ? zc[Math.floor(Re() * 4)]
        : g
          ? new Color(1, 0.99, 0.985).lerp(y, f ? 0.45 : 0.19).multiplyScalar(0.69 + Re() * 0.71)
          : y;
      this.throw(
        j,
        B,
        P,
        S,
        R,
        q * (L ? 0.47 : 1),
        u ? 1.5 + Re() * 1.1 : L ? 0.15 : 1.1 + Re() * 0.5,
        u ? 1.31 : 1,
        s,
        n,
        o,
        t,
        g && !L,
      );
    }
    if ((f || u) && Re() < 0.26) {
      this.throw("beam", c, d, h, sl.beam, 1.5 + Re() * 1.15, 0.76, 0.57, s, n, o * 0.62, t, true);
    }
    if ((f || u) && Re() < 0.16) {
      this.throw(
        u ? "slabHero" : kh(e.b) ? "brickHero" : "concreteHero",
        c,
        d,
        h,
        new Color(0.94, 0.91, 0.86),
        1.64 + Re() * 1.09,
        1,
        0.89,
        s,
        n,
        o * 0.45,
        t,
        true,
      );
    }
    this.flecks(e, g && !v ? (t ? 3 : 6) : 2, s, n, o, false, a, r, l);
    if (g && Re() < 0.095) this.fx.cloud?.(new Vector3(c, d, h), 2.8 + Re() * 3.1);
  }

  flecks(e: any, t: number, s: number, n: number, o: number, a: boolean, r = 0, l = 0, c = 0): void {
    const d = Math.ceil(t * this.intensity);
    for (let h = 0; h < d; h += 1) {
      if (this.live.length > this.liveLimit * 0.8) return;
      const f = a ? zc[h % 4] : vh[h % 5];
      this.throw(
        a ? "glass" : "chip",
        e.x + r + tt() * e.w * 0.39,
        Math.max(0.26, e.y + l + tt() * e.h * 0.4),
        e.z + c + tt() * e.d * 0.39,
        f,
        0.09 + Re() * (a ? 0.43 : 0.34),
        a ? 0.085 : 0.55,
        a ? 0.52 : 0.85,
        s,
        n,
        o * 1.35,
        false,
        false,
      );
    }
  }

  throw(
    e: string,
    t: number,
    s: number,
    n: number,
    o: Color,
    a: number,
    r: number,
    l: number,
    c: number,
    d: number,
    h: number,
    f: boolean,
    u: boolean,
  ): any {
    if (this.live.length >= this.liveLimit) return undefined;
    const p = e === "chip" || e === "glass";
    const m = (p ? 6 : 3.3) + Re() * (p ? 11 : 8);
    const g = (p ? 7 : 3.6) * (f ? 0.53 : 1);
    const y = m * h;
    const b = Re() * 5 + 1.8;
    const entry = {
      kind: e,
      x: t,
      y: s,
      z: n,
      c: o,
      s: a,
      sy: a * r,
      sz: a * l,
      vx: c * y + tt() * g,
      vz: d * y + tt() * g,
      vy: f ? -(2 + Re() * 6) : (0.6 + Re() * m) * h,
      rx: tt() * 2,
      ry: Re() * PI,
      rz: tt() * 2,
      wx: tt() * b,
      wy: tt() * b,
      wz: tt() * b,
      age: 0,
      hits: 0,
      keep: u || Re() < (p ? 0.18 : 0.32),
      lift: Math.max(0.027, a * r * (this.thickness[e] || 0.2)),
    };
    this.live.push(entry);
    this.spawned += 1;
    this.peak = Math.max(this.peak, this.live.length);
    return this.live[this.live.length - 1];
  }

  floor(x: number, z: number): number {
    const s = this.city.grid ?? 10;
    const n = Math.floor((x + s * 16) / 32);
    const o = Math.floor((z + s * 16) / 32);
    if (n < 0 || n >= s || o < 0 || o >= s) return 0;
    const a = this.city.blocks?.[n * s + o];
    if (!a) return 0;
    if (a.resort) return this.city.tide?.rubbleHeight?.(x, z) || 0.04;
    if (Math.abs(x - a.x) > 11 || Math.abs(z - a.z) > 11) return 0;
    return wa(a, x, z);
  }

  placeSettled(
    e: string,
    t: number,
    s: number,
    n: number,
    o: Color,
    a: number,
    r: number,
    l: number,
    c: number,
    d: number,
    h: number,
    ownerKey?: string,
  ): number {
    const pool = this.solid[e];
    if (!pool) return -1;
    return pool.put(Sc(t, s, n, c, d, h, a, r, l), o, ownerKey);
  }

  settle(e: any, t: any): void {
    const s = this.solid[e.kind];
    if (!s) return;
    e.ry += tt() * 0.14;
    const n = t ? t.f * 3.6 + 0.16 : this.floor(e.x, e.z);
    const o = !t && n > 0.25;
    const a = e.kind === "beam" ? 0.043 : o ? 0.36 : 0.102;
    const r = tt() * a;
    const l = tt() * a;
    const c = e.lift * 0.83 + Math.max(Math.abs(r) * e.sz, Math.abs(l) * e.s) * 0.26;
    const d = n + c + (o ? Re() * 0.18 : 0);
    const h = s.put(Sc(e.x, d, e.z, r, e.ry, l, e.s, e.sy, e.sz), e.c, this.ownerOfEntry(e));
    if (t) {
      if (!this.lodged.has(t)) this.lodged.set(t, []);
      this.lodged.get(t)!.push({ s: e, batch: s, slot: h, serial: s.index });
    }
  }

  private blockKeyAt(x: number, z: number): string | undefined {
    const s = this.city?.grid ?? 10;
    const n = Math.floor((x + s * 16) / 32);
    const o = Math.floor((z + s * 16) / 32);
    if (n < 0 || n >= s || o < 0 || o >= s) return undefined;
    const a = this.city?.blocks?.[n * s + o];
    const key = a?.__k7Key;
    return typeof key === "string" ? key : undefined;
  }

  private ownerOfEntry(e: any): string | undefined {
    if (!e) return undefined;
    const key = e.__k7Key;
    // branch-justification: ①`__k7Key` 由 k7TileHost 的 spawn/block 打标，类型可能是任意 tag；②仅接受 string owner id，否则回退城市格查找。
    if (typeof key === "string") return key;
    return this.blockKeyAt(e.x, e.z);
  }

  private ownerOfMesh(mesh: any): string | undefined {
    const key = mesh?.userData?.k7Key;
    // branch-justification: ①mound mesh 的 owner 标记来自 k7TileHost/ collapse；②只认 string owner id。
    return typeof key === "string" ? key : undefined;
  }

  residueForKey(key: string): { live: number; mounds: number; solid: number } {
    let live = 0;
    for (const e of this.live) if (this.ownerOfEntry(e) === key) live += 1;
    let mounds = 0;
    for (const [block, mesh] of this.mounds) {
      if (this.ownerOfMesh(mesh) === key || block?.__k7Key === key) mounds += 1;
    }
    let solid = 0;
    for (const s of Object.values(this.solid)) solid += s.owners.get(key)?.size ?? 0;
    return { live, mounds, solid };
  }

  removeKey(key: string): number {
    let removed = 0;
    for (let n = this.live.length - 1; n >= 0; n -= 1) {
      if (this.ownerOfEntry(this.live[n]) === key) {
        this.live.splice(n, 1);
        removed += 1;
      }
    }
    for (const [block, mesh] of [...this.mounds]) {
      if (this.ownerOfMesh(mesh) === key || block?.__k7Key === key) {
        mesh.removeFromParent?.();
        mesh.geometry?.dispose?.();
        this.mounds.delete(block);
        removed += 1;
      }
    }
    for (const s of Object.values(this.solid)) removed += s.removeOwner(key);
    for (const [block, list] of [...this.lodged]) {
      const next = list.filter((it: any) => this.ownerOfEntry(it?.s) !== key);
      if (next.length !== list.length) {
        removed += list.length - next.length;
        if (next.length > 0) this.lodged.set(block, next);
        else this.lodged.delete(block);
      }
    }
    for (const block of [...this.slumping.keys()]) {
      if (block?.__k7Key === key) this.slumping.delete(block);
    }
    for (const block of [...this.slid.keys()]) {
      if (block?.__k7Key === key) this.slid.delete(block);
    }
    return removed;
  }

  collapse(e: any, t: number, ownerKey?: string): void {
    if (t !== 0 || this.mounds.has(e)) return;
    // branch-justification: K7 owner 塌楼圆丘+碎块由 rubbleLayer 唯一绘制，legacy fx mound 仅保留非 K7/单机全局路径
    if (ownerKey ?? e.__k7Key) return;
    const s = e.rubbleScale ?? 1;
    const n = new PlaneGeometry(21.4 * s, 21.4 * s, 19, 19);
    n.rotateX(-PI / 2);
    const o = n.attributes.position;
    const a: number[] = [];
    for (let c = 0; c < o.count; c += 1) {
      let d = o.getX(c);
      let h = o.getZ(c);
      const f = hi(d + e.x, h + e.z);
      d += 0.42 * (f - 0.5);
      h += 0.43 * (hi(h, d) - 0.5);
      const u = wa(e, d + e.x, h + e.z);
      o.setXYZ(c, d, u - 0.095 + (f - 0.31) * 0.44 * smoothstep(u, 0.17, 0.7), h);
      const p = 0.47 + f * 0.49;
      a.push(p * 0.99, p * 0.96, p * 0.93);
    }
    n.setAttribute("color", new Float32BufferAttribute(a, 3));
    n.computeVertexNormals();
    const r = new Mesh(n, this.siteMat);
    r.position.set(e.x, 0, e.z);
    r.receiveShadow = true;
    r.castShadow = true;
    this.group.add(r);
    this.mounds.set(e, r);
    for (let c = 0; c < Math.ceil(18 * s); c += 1) {
      const d = hi(c + 14, e.x) * PI * 2;
      const h = Math.sqrt(hi(c + 2, e.z)) * 8.3 * s;
      const f = e.x + Math.cos(d) * h;
      const u = e.z + Math.sin(d) * h;
      const p = (1.8 + 2.8 * hi(f, u)) * Math.sqrt(s);
      const m = c < 3 ? "pile" : c % 3 === 1 && !kh(e) ? "concreteHero" : cm[c % 3];
      const g = wa(e, f, u) + p * (m === "pile" ? 0.07 : 0.023);
      this.solid[m]?.put(
        Sc(f, g, u, tt() * 0.35, d, tt() * 0.39, p, p * 0.92, p * 0.89),
        new Color(1, 0.96, 0.89),
      );
    }
  }

  tick(e: number): void {
    this.blastTime -= e;
    this.sag(e);
    this.nextDust = (this.nextDust || 0) - e;
    for (let n = this.clusters.length - 1; n >= 0; n -= 1) {
      const o = this.clusters[n];
      const a = o.part;
      o.t += e;
      const r = o.nx * o.push * o.t;
      const l = o.nz * o.push * o.t;
      const c = -16 * o.t * o.t + (o.fall ? -2 : 1.5) * o.t;
      if (o.t >= o.age) {
        for (const d of a.items) {
          // branch-justification: 只写 __k7Slot 当前槽位且跳过隐藏件（__k7Tier===-1），不再按 batch 下标直写他楼槽位
          if ((d.b as { __k7Pack?: boolean }).__k7Pack === true) {
            const slot = (d as { __k7Slot?: number; __k7Tier?: number }).__k7Slot;
            if (typeof slot === "number" && (d as { __k7Tier?: number }).__k7Tier !== -1) {
              d.b.mesh?.setMatrixAt?.(slot, wh);
              this.city.markDirtySlot?.(d.b, slot);
            }
          } else {
            d.b.mesh?.setMatrixAt?.(d.i, wh);
            this.city.markDirtySlot?.(d.b, d.i);
          }
        }
        this.split(a, o.fall, o.nx, o.nz, o.blast, r + o.ox, c + o.oy, l + o.oz);
        this.clusters[n] = this.clusters[this.clusters.length - 1];
        this.clusters.pop();
      }
    }
    for (let n = this.live.length - 1; n >= 0; n -= 1) {
      const o = this.live[n];
      o.age += e;
      o.vy -= 27 * e;
      o.x += e * o.vx;
      o.z += e * o.vz;
      o.y += e * o.vy;
      o.rx += o.wx * e;
      o.ry += o.wy * e;
      o.rz += o.wz * e;
      if (o.vy < 0) {
        const a = o.y - o.lift;
        const r = this.city.crossedSlab?.(o.x, o.z, a, a - o.vy * e);
        if (!r && a > 3.3) continue;
        const l = (r ? r.f * 3.6 + 0.16 : this.floor(o.x, o.z)) + o.lift;
        if (o.y <= l) {
          o.y = l;
          if (this.nextDust <= 0 && !o.hits && o.s > 1.35 && o.vy < -13) {
            this.nextDust = 0.044;
            this.fx.cloud?.(
              new Vector3(o.x, l, o.z),
              Math.min(5, o.s * 1.56),
              14535091,
              o.vx * 0.52,
              o.vz * 0.52,
            );
            if (o.vy < -18) this.fx.audio?.play?.("debris", { x: o.x, y: l, z: o.z });
          }
          o.hits += 1;
          this.bounces += 1;
          o.vy *= -0.255;
          o.vx *= 0.52;
          o.vz *= 0.52;
          o.wx *= 0.4;
          o.wz *= 0.4;
          if (o.hits >= 3 || o.vy < 1.05) {
            if (o.keep) this.settle(o, r);
            this.live[n] = this.live[this.live.length - 1];
            this.live.pop();
          }
        }
      }
    }
  }

  draw(): void {
    const slumpTmp = new Matrix4();
    const dirtySlots = new Map<any, number[]>();
    const noteSlot = (batch: any, slot: number): void => {
      if (!batch || typeof slot !== "number" || slot < 0) return;
      const list = dirtySlots.get(batch);
      if (list) list.push(slot);
      else dirtySlots.set(batch, [slot]);
    };
    for (const [t, s] of this.slumping) {
      for (const n of t.parts) {
        if (n.dead || n.f < t.failed || n.kind === "prop") continue;
        for (const o of n.items) {
          if ((o.b as { __k7Pack?: boolean }).__k7Pack === true) {
            const slot = (o as { __k7Slot?: number; __k7Tier?: number }).__k7Slot;
            if (typeof slot === "number" && (o as { __k7Tier?: number }).__k7Tier !== -1) {
              slumpTmp.multiplyMatrices(s.mat, o.m);
              o.b.mesh?.setMatrixAt?.(slot, slumpTmp);
              noteSlot(o.b, slot);
            }
          } else {
            slumpTmp.multiplyMatrices(s.mat, o.m);
            o.b.mesh?.setMatrixAt?.(o.i, slumpTmp);
            noteSlot(o.b, o.i);
          }
        }
      }
    }
    for (const t of this.clusters) {
      const s = t.part;
      const n = t.t;
      const o = t.nx * t.push * n;
      const a = t.nz * t.push * n;
      const r = -16 * n * n + (t.fall ? -2 : 1.5) * n;
      const l = n * t.angle;
      const pr = new Matrix4();
      pr.makeRotationFromEuler(oa.rotation.set(l, l * 0.64, l * 0.81));
      pr.setPosition(t.cx + o, s.y + t.oy + r, t.cz + a);
      pr.multiply(new Matrix4().makeTranslation(-t.cx, -s.y - t.oy, -t.cz));
      if (t.frame) pr.multiply(t.frame);
      const sm = new Matrix4();
      for (const c of s.items) {
        // branch-justification: 只写 __k7Slot 当前槽位且跳过隐藏件（__k7Tier===-1），避免按 batch 下标直写他楼槽位
        if ((c.b as { __k7Pack?: boolean }).__k7Pack === true) {
          const slot = (c as { __k7Slot?: number; __k7Tier?: number }).__k7Slot;
          if (typeof slot !== "number" || (c as { __k7Tier?: number }).__k7Tier === -1) continue;
          sm.multiplyMatrices(pr, c.m);
          c.b.mesh?.setMatrixAt?.(slot, sm);
          noteSlot(c.b, slot);
        } else {
          sm.multiplyMatrices(pr, c.m);
          c.b.mesh?.setMatrixAt?.(c.i, sm);
          noteSlot(c.b, c.i);
        }
      }
    }
    for (const [batch, slots] of dirtySlots) {
      const im = batch?.mesh?.instanceMatrix;
      if (!im) continue;
      const sorted = [...new Set(slots)].sort((a, b) => a - b);
      let start = sorted[0];
      let prev = start;
      for (let i = 1; i < sorted.length; i += 1) {
        const s = sorted[i];
        if (s === prev + 1) {
          prev = s;
          continue;
        }
        im.addUpdateRange?.(start * 16, (prev - start + 1) * 16);
        start = s;
        prev = s;
      }
      im.addUpdateRange?.(start * 16, (prev - start + 1) * 16);
      im.needsUpdate = true;
    }
    for (const t of Object.values(this.moving)) t.reset();
    for (const t of this.live) {
      const m = this.moving[t.kind];
      if (!m) continue;
      m.put(Sc(t.x, t.y, t.z, t.rx, t.ry, t.rz, t.s, t.sy, t.sz), t.c);
    }
    for (const t of Object.values(this.moving)) t.flush();
    for (const t of Object.values(this.solid)) t.flush();
  }

  clear(): void {
    this.live.length = 0;
    this.clusters.length = 0;
    this.resetCounters();
    this.blastTime = 0;
    this.nextDust = 0;
    for (const e of this.mounds.values()) {
      e.removeFromParent();
      e.geometry.dispose();
    }
    for (const e of this.slumping.keys()) {
      for (const t of e.parts ?? []) {
        if (!t.dead && t.f >= e.failed) {
          for (const s of t.items ?? []) {
            // branch-justification: 只写 __k7Slot 当前槽位且跳过隐藏件（__k7Tier===-1），避免按 batch 下标直写他楼槽位
            if ((s.b as { __k7Pack?: boolean }).__k7Pack === true) {
              const slot = (s as { __k7Slot?: number; __k7Tier?: number }).__k7Slot;
              if (typeof slot === "number" && (s as { __k7Tier?: number }).__k7Tier !== -1) {
                s.b.mesh?.setMatrixAt?.(slot, s.m);
              }
            } else {
              s.b.mesh?.setMatrixAt?.(s.i, s.m);
            }
            this.city.dirty?.add?.(s.b);
          }
        }
      }
    }
    this.slumping.clear();
    this.slid.clear();
    this.lodged.clear();
    this.mounds.clear();
    for (const e of [...Object.values(this.solid), ...Object.values(this.moving)]) e.reset();
  }
}

/** Vendor class name alias. */
export { Rubble as hm };
