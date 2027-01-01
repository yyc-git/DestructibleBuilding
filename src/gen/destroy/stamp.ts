/**
 * Vendor-aligned destruction fx root + stamp/pavement/fire/impacts (`Rk` + `dk` + `uk` + `bk`,
 * Phase 3a).
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split pretty L14046-15888: `sk` pavement texture, `nk/ok/ak` shoe footprint profile + map,
 *   `Af` footprint encode, `L5/Fd/Hd/Hu/k4/hk/Vd/Zd` / `dk` (pavement), `Xr/fk/Kd/uk` (fire),
 *   `bk` (pulse smoke), `p3/m3/M4/Pk/Ik/Ek/z4/Lk` textures, `Rk` (fx root: aim/cloud/crushTank/
 *   stats/shatter/strike/collapse/stamp/remove/clear/tick).
 *
 * Node 说明：所有 canvas 贴图（Pk/Ik/Ek、`z4=ash.jpg`）在无 document 时退化为 1x1
 *   DataTexture/Texture；`sk()`/`ok()` 为纯 Math → DataTexture，可在 Node 运行。真实贴图接线
 *   由 Phase 3b 渲染桥替换占位（登记在报告）。
 */
// branch-justification: ①`dk/uk/bk/Rk` 的 kind 与状态分支（stomp/jump/landing/grind/walk、
//   ped/car/wall/slab/roof、fire/smoke）是 vendor 冻结的分支标签，必须字面量才能逐行对齐；
//   ②配置化会让 stamp/pool 语义与后续渲染桥验收失去对照。
import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NearestFilter,
  Object3D,
  PlaneGeometry,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  RingGeometry,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
  Vector4,
} from "three";
import { Ee, patchMaterial } from "../render/materials";
import { moundHeight as wa } from "./city";
import { Comets, Guide, Sparkles, Wrecks } from "./fxExtra";
import { Rubble } from "./rubble";

const PI = Math.PI;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const smoothstep = (x: number, min: number, max: number): number => MathUtils.smoothstep(x, min, max);
const Re = Math.random;
const Qs = Math.random;
const v4 = (seed: number): (() => number) => () => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
};

// Vendor globals used by pavement placement (city constructor updates Ea to span; M1 = resort center).
export const Ea = { value: 160 };
export const M1 = { value: 1e6 };
export const k1 = { value: new Vector2() };

const Fu = PI;
const Oi = new Object3D();
const Ud = new Color();
const lk = 7832465;
const ck = 13024168;
const j1 = 48;

function Fd(i: number, e: number): boolean {
  return (
    Math.abs(i) < Ea.value &&
    Math.abs(e) < Ea.value &&
    Math.abs(i - 32 * Math.round(i / 32)) >= 5 &&
    Math.abs(e - 32 * Math.round(e / 32)) >= 5
  );
}

function k4(parent: any, geometry: BufferGeometry, material: any, limit: number): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, limit);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  parent?.add?.(mesh);
  return mesh;
}

function Hu(i: number, e: number): boolean {
  const t = Math.floor(i / 32);
  const s = Math.floor(e / 32);
  const n = (((s % 10) + 15) % 10) * 10 + (((t % 10) + 15) % 10);
  return (
    (n === k1.value.x || n === k1.value.y) &&
    Math.abs(i - 32 * t - 16) < 10.2 &&
    Math.abs(e - 32 * s - 16) < 9.8
  );
}

function Hd(i: number, e: number): boolean {
  const t = Math.floor(i / 32);
  const s = Math.floor(e / 32);
  const n = Math.abs(i - 32 * t - 16);
  const o = Math.abs(e - 32 * s - 16);
  return Hu(i, e) ? false : (t + 2 * s) % 5 === 0 && n >= 1 && o >= 1 && n <= 9 && o <= 9;
}

function L5(i: number): { x: number; z: number; nx: number; nz: number } {
  const s = 0.027 * Fu;
  let n = (i % 1) * 2 * (0.124 + s);
  let o = 1;
  if (n >= 0.124 + s) {
    n -= 0.124 + s;
    o = -1;
  }
  const a = Math.max(0, n - 0.124) / 0.027;
  const r = Math.cos(a) * o;
  const l = Math.sin(a) * o;
  return { x: 0.027 * r, z: o * (Math.min(0.124, n) - 0.124 * 0.5) + 0.027 * l, nx: r, nz: l };
}

const Vu = -0.025;
const Zu = 0.15;
const Ku = 0.255;
const WU_FRAG = `
  vec2 at=abs(vPave.xz);
  if(max(at.x,at.y)>citySpan+6.)discard;
  vec2 curb=abs(mod(vPave.xz,32.)-16.);
  bool paved=max(at.x,at.y)<citySpan&&max(curb.x,curb.y)<=11.;
  vec2 cell=floor(vPave.xz/32.);
  vec2 lot=mod(cell+5.,10.);
  float key=lot.x+10.*lot.y;
  bool parking=(key==parkingTiles.x||key==parkingTiles.y);
  bool lawn=paved&&!parking&&mod(cell.x+2.*cell.y,5.)==0.&&max(curb.x,curb.y)<=9.&&min(curb.x,curb.y)>=1.;
  // Tidebay has a continuous deck over the street grid.
  vec2 pier=abs(vPave.xz-vec2(resortCenter,-resortCenter));
  if(max(pier.x,pier.y)<154.){paved=true;lawn=false;}
  else if(parking&&paved&&curb.x<=10.2&&curb.y<=9.8)lawn=true;
  if((vPave.y>.1)!=paved || (vPave.y>.2)!=lawn)discard;
`;

function hk(scene: any, profile: any): InstancedMesh {
  const t = (profile?.w ?? 0.15) * 0.5;
  const s = (profile?.d ?? 0.3) * 0.5;
  const n = new BufferGeometry();
  const o: number[] = [];
  const a: number[] = [];
  const r: number[] = [];
  for (const d of [Vu, Zu, Ku]) {
    const h = o.length / 3;
    o.push(-t, d, -s, -t, d, s, t, d, s, t, d, -s);
    a.push(0, 0, 0, 1, 1, 1, 1, 0);
    r.push(h, h + 1, h + 2, h, h + 2, h + 3);
  }
  n.setAttribute("position", new Float32BufferAttribute(o, 3));
  n.setAttribute("uv", new Float32BufferAttribute(a, 2));
  n.setAttribute("wear", new InstancedBufferAttribute(new Float32Array(j1 * 2), 2).setUsage(DynamicDrawUsage));
  n.setIndex(r);
  const l: any = new MeshLambertMaterial({
    map: profile?.map ?? sk(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -0.18,
    polygonOffsetUnits: -1,
    alphaTest: 0.026,
  });
  l.onBeforeCompile = (d: any): void => {
    d.uniforms.citySpan = Ea;
    d.uniforms.parkingTiles = k1;
    d.uniforms.resortCenter = M1;
    d.fragmentShader = `uniform float citySpan,resortCenter; uniform vec2 parkingTiles;\n` + d.fragmentShader;
    d.uniforms.night = Ee.night;
    d.uniforms.dusk = Ee.dusk;
    const h = `varying vec3 vPave; varying float pressure;\n`;
    d.vertexShader =
      h +
      `attribute vec2 wear;\n` +
      d.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      vPave=(instanceMatrix*vec4(transformed,1.)).xyz;
      vMapUv.x=(vMapUv.x+wear.x)*.5;
      pressure=wear.y;`,
      );
    d.fragmentShader =
      h +
      `uniform float night,dusk;\n` +
      d.fragmentShader.replace(
        "#include <map_fragment>",
        `
      ${WU_FRAG}
      #include <map_fragment>
      diffuseColor.rgb*=mix(mix(vec3(1.),vec3(1.12,.82,.68),dusk),vec3(.29,.37,.58),night);
      diffuseColor.rgb*=1.-.2*pressure;
      diffuseColor.a*=.87+.13*pressure;`,
      );
  };
  const c = k4(scene, n, l, j1);
  c.renderOrder = -3;
  return c;
}

function Vd(scene: any, seed: number, profile: any): InstancedMesh {
  const s = profile?.edge ?? L5;
  const n = profile?.loops ?? [Array.from({ length: 60 }, (_p, m) => L5(m / 60))];
  const o: number[] = [];
  const a: number[] = [];
  const r: number[] = [];
  const l: number[] = [];
  const c = new Color(1250599);
  const d = new Color(14998730);
  for (const p of [Vu, Zu, Ku]) {
    let g = (w: number, x: number, v: any, M: Color, C: number): void => {
      o.push(w, p, x);
      r.push(v ? w - v.x : 0, v ? x - v.z : 0);
      a.push(M.r, M.g, M.b, C);
    };
    const y = (): void => {
      const w = o.length / 3 - 6;
      l.push(w, w + 1, w + 3, w + 1, w + 4, w + 3, w + 1, w + 2, w + 4, w + 2, w + 5, w + 4);
    };
    const b = (
      w: any,
      x: number,
      v: number,
      M: number,
      C: number,
      z: number,
      k: number,
      A: boolean,
    ): void => {
      const T = -Math.sin(M);
      const I = Math.cos(M);
      let E: { x: number; z: number } | undefined;
      for (let L = 0; L <= C; L += 1) {
        const B = z * (1 - L / C) * (0.72 + m() * 0.62);
        g(x - T * B, v - I * B, w, c, 0.92);
        g(x + T * B, v + I * B, w, c, 0.86);
        g(x + T * B * 1.87, v + I * B * 1.87, w, d, 0.42);
        if (L) y();
        if (A && L === 3) E = { x, z: v };
        const S = M + (m() - 0.5) * 1.42;
        const P = k * (0.66 + m() * 0.76);
        x += Math.cos(S) * P;
        v += Math.sin(S) * P;
      }
      if (E) {
        b(w, E.x, E.z, M + (m() < 0.5 ? -1 : 1) * (0.65 + m() * 0.7), 3, z * 0.51, k * 0.72, false);
      }
    };
    const m = v4(seed);
    for (const w of n) {
      for (let x = 0; x <= w.length; x += 1) {
        const { x: v, z: M, nx: C, nz: z, size: k = 1 } = w[x % w.length];
        const A = (0.011 + m() * 0.013) * k;
        g(v - C * 0.012 * k, M - z * 0.012 * k, null, c, 0);
        g(v, M, null, c, profile != null && profile.bare ? 0.19 : 0.85);
        g(v + C * A, M + z * A, null, c, 0);
        if (x) y();
      }
    }
    for (let w = 0; w < 18; w += 1) {
      const x = s((w + m() * 0.77) / 18);
      const v = Math.atan2(x.nz + 5 * x.z, x.nx) + (m() - 0.5) * 0.88;
      b(x, x.x, x.z, v, 6, (0.0016 + m() * 0.002) * Math.sqrt(x.size ?? 1), 0.012 + m() * 0.013, m() < 0.72);
    }
  }
  const h = new BufferGeometry();
  h.setAttribute("position", new Float32BufferAttribute(o, 3));
  h.setAttribute("color", new Float32BufferAttribute(a, 4));
  h.setAttribute("uv", new Float32BufferAttribute(r, 2));
  h.setAttribute("reach", new InstancedBufferAttribute(new Float32Array(j1 / 2), 1).setUsage(DynamicDrawUsage));
  h.setIndex(l);
  const f: any = new MeshLambertMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -0.18,
    polygonOffsetUnits: -1,
  });
  f.forceSinglePass = true;
  f.onBeforeCompile = (p: any): void => {
    p.uniforms.citySpan = Ea;
    p.uniforms.parkingTiles = k1;
    p.uniforms.resortCenter = M1;
    p.fragmentShader = `uniform float citySpan,resortCenter; uniform vec2 parkingTiles;\n` + p.fragmentShader;
    p.vertexShader =
      `varying vec3 vPave; attribute float reach;\n` +
      p.vertexShader.replace(
        "#include <begin_vertex>",
        `
      vec3 transformed=position;
      transformed.xz+=uv*(reach-1.);
      vPave=(instanceMatrix*vec4(transformed,1.)).xyz;`,
      );
    p.fragmentShader =
      `varying vec3 vPave;\n` +
      p.fragmentShader.replace(
        "#include <color_fragment>",
        `
      ${WU_FRAG}
      #include <color_fragment>`,
      );
  };
  const u = k4(scene, h, f, j1 / 2);
  u.renderOrder = -2;
  return u;
}

function Zd(seed: number, e: number): BufferGeometry {
  const t = v4(seed);
  const s: number[] = [];
  const n: number[] = [];
  const o: number[][] = [];
  const a: number[][] = [];
  const r: number[][] = [];
  const l: number[][] = [];
  for (let h = 0; h < e; h += 1) {
    const f = (-2 * Fu * (h + t() * 0.32)) / e;
    const u = 0.4 + t() * 0.18;
    const p = u * Math.cos(f);
    const m = u * Math.sin(f);
    a.push([p * 0.87, -0.5, m * 0.87]);
    r.push([p, 0.22 + t() * 0.17, m]);
    l.push([p * 0.86, 0.5, m * 0.86]);
  }
  function c(h: number[], f: number[], u: number[], p: number): void {
    s.push(...h, ...f, ...u);
    for (let m = 0; m < 3; m += 1) n.push(p, p, p);
  }
  for (let h = 0; h < e; h += 1) {
    const f = (h + 1) % e;
    c([0, 0.5, 0], l[h], l[f], 0.94 + t() * 0.12);
    c(l[h], r[h], r[f], 1.42);
    c(l[h], r[f], l[f], 1.48);
    c(r[h], a[h], a[f], 0.47);
    c(r[h], a[f], r[f], 0.58);
    c([0, -0.5, 0], a[f], a[h], 0.26);
    o.push(a[h], r[h], l[h]);
  }
  const d = new BufferGeometry();
  d.setAttribute("position", new Float32BufferAttribute(s, 3));
  d.setAttribute("color", new Float32BufferAttribute(n, 3));
  d.computeVertexNormals();
  (d.userData as any).hull = o;
  return d;
}

// --- shoe footprint profile helpers (`nk`/`ok`/`ak`/`Af`) ------------------------------------
const { clamp: ya } = MathUtils;
const a1 = 24;
const ON = 40;
const CO = 80;
const CF = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const Kl = new WeakMap<any, string>();

function Af(pressure: any): string {
  if (pressure?.data?.length !== ON * CO) return "";
  if (Kl.has(pressure)) return Kl.get(pressure)!;
  let e = pressure.bare ? "B" : "S";
  const t = pressure.data;
  for (let n = 0; n < t.length; n += 2) e += CF[(t[n] >> 5) * 8 + (t[n + 1] >> 5)];
  Kl.set(pressure, e);
  return e;
}

function nk(shoe: any): string {
  if (!shoe || !(shoe.width > 0 && shoe.width < 0.5 && shoe.length > 0 && shoe.length < 0.5) || shoe.rows?.length !== a1) {
    return "";
  }
  const e = [Math.round(shoe.width * 1e5), Math.round(shoe.length * 1e5)];
  let t = false;
  for (const n of shoe.rows) {
    if (!Number.isFinite(n?.[0]) || !Number.isFinite(n[1])) return "";
    if (n[1] > n[0]) t = true;
    e.push(Math.round(ya(n[0], -0.5, 0.5) * 1e3), Math.round(ya(n[1], -0.5, 0.5) * 1e3));
  }
  return t ? e.join(",") + Af(shoe.pressure) : "";
}

function ok(shoe: any, e: number, t: number): DataTexture {
  const o = new Uint8ClampedArray(589824);
  const { width: a, length: r, rows: l } = shoe;
  const c = shoe.pressure?.data;
  const d = (y: number, b: number): number => (y >= 0 && y < 40 && b >= 0 && b < 80 ? c[b * 40 + y] / 255 : 0);
  function h(y: number, b: number): number {
    if (!c) {
      if (b < 0 || b >= 1) return 0;
      const [k, A] = l[Math.floor(b * a1)];
      return ya(Math.min(y - 0.5 - k, A + 0.5 - y) * 17, 0, 0.83);
    }
    const w = y * 40 - 0.5;
    const x = b * 80 - 0.5;
    const v = Math.floor(w);
    const M = Math.floor(x);
    const C = w - v;
    const z = x - M;
    return (d(v, M) * (1 - C) + d(v + 1, M) * C) * (1 - z) + (d(v, M + 1) * (1 - C) + d(v + 1, M + 1) * C) * z;
  }
  const f = new Float32Array(192 * 384);
  let u = 7314;
  const p = (): number => (u = (Math.imul(u, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  for (let y = 0; y < 384; y += 1) {
    for (let b = 0; b < 192; b += 1) {
      const w = (((b + 0.5) / 192 - 0.5) * e) / a + 0.5;
      const x = (((y + 0.5) / 384 - 0.5) * t) / r + 0.5;
      f[y * 192 + b] = h(w, x);
    }
  }
  for (let y = 4; y < 380; y += 1) {
    for (let b = 4; b < 188; b += 1) {
      const w = y * 192 + b;
      const x = f[w];
      const v = Math.max(f[w - 4], f[w + 4], f[w - 768], f[w + 768]);
      if (x + v < 0.02) continue;
      const M = f[w + 384 + 2] - f[w - 384 - 2];
      for (let C = 0; C < 2; C += 1) {
        const z = ((y * 2 + C) * 192 + b) * 4;
        const k = p() * 34 + p() * 18;
        const A = Math.max(0, v - x);
        const T = 77 - x * 52 + k - M * 53 + A * 61;
        o[z] = T;
        o[z + 1] = T + 3;
        o[z + 2] = T + 11;
        o[z + 3] = Math.sqrt(x) * (206 + k) + A * 74;
      }
    }
  }
  const m = new DataTexture(new Uint8Array(o.buffer), 384, 384, RGBAFormat);
  m.colorSpace = SRGBColorSpace;
  m.magFilter = NearestFilter;
  m.minFilter = LinearMipmapLinearFilter;
  m.generateMipmaps = true;
  m.anisotropy = 2;
  m.needsUpdate = true;
  return m;
}

function ak(shoe: any): any {
  const { width: e, length: t } = shoe;
  const s = shoe.rows;
  const n: any[] = [];
  const o: any[] = [];
  const a: any[] = [];
  const r = t / a1;
  let l = 0;
  for (let u = 0; u < a1; ) {
    let y = function (x: any, v: number): any {
      const M = Math.min((x.hi - x.lo) * 0.16, r * 0.35);
      return { lo: x.lo + M, hi: x.hi - M, z: x.z + v * r * 0.5 };
    };
    const p: any[] = [];
    for (; u < a1; ) {
      const x = ya(s[u][0], -0.5, 0.5);
      const v = ya(s[u][1], -0.5, 0.5);
      if (x >= v) {
        u += 1;
        break;
      }
      const M = (u + 0.5) * r - t * 0.5;
      p.push({ lo: x * e, hi: v * e, z: M });
      u += 1;
    }
    if (!p.length) continue;
    const m = p[0];
    const g = p[p.length - 1];
    p.unshift(y(m, -1));
    p.push(y(g, 1));
    n.push(p);
    const b: any[] = [];
    for (const x of p) b.push({ x: x.hi, z: x.z });
    for (let x = p.length - 1; x >= 0; x -= 1) b.push({ x: p[x].lo, z: p[x].z });
    for (let x = 0; x < b.length; x += 1) {
      const v = b[x];
      const M = b[(x + 1) % b.length];
      const C = M.x - v.x;
      const z = M.z - v.z;
      const k = Math.hypot(C, z);
      a.push({ p: v, q: M, start: l, l: k, nx: z / k, nz: -C / k });
      l += k;
    }
    const w = ya(
      Math.min(
        Math.max(...p.map((x: any) => x.hi - x.lo)) / 0.05,
        (g.z - m.z + r) / 0.05,
      ),
      0.22,
      1.2,
    );
    for (let x = 0; x < b.length; x += 1) {
      const v = a[a.length - b.length + ((x + b.length - 1) % b.length)];
      const M = a[a.length - b.length + x];
      const C = v.nx + M.nx;
      const z = v.nz + M.nz;
      const k = Math.hypot(C, z) || 1;
      Object.assign(b[x], { nx: C / k, nz: z / k, size: w });
    }
    o.push(b);
  }
  if (!n.length) return null;
  function c(u: number): any {
    const p = u * l;
    const m = a.find((v: any) => p <= v.start + v.l) || a[a.length - 1];
    const { p: g, q: y, nx: b, nz: w } = m;
    const x = ya((p - m.start) / m.l, 0, 1);
    return {
      x: g.x + (y.x - g.x) * x,
      z: g.z + (y.z - g.z) * x,
      nx: b,
      nz: w,
      size: g.size,
    };
  }
  const d = e + t * 0.44;
  const h = t * 1.4;
  return { edge: c, loops: o, w: d, d: h, bare: !!shoe.pressure?.bare, map: ok(shoe, d, h) };
}

// --- pavement texture (`sk`) — pure Math -> DataTexture ---------------------------------------
const Os = 192;
const mo = 384;
let Gs: DataTexture | undefined;
function sk(): DataTexture {
  if (Gs) return Gs;
  const i = new Uint8ClampedArray(2 * Os * mo * 4);
  let e = 178462;
  const t = (): number => (e = (Math.imul(e, 1664525) + 1013904223) >>> 0) / 4294967296;
  const s = Float32Array.from({ length: 16384 }, () => t() - 0.5);
  function n(o: number, a: number): number {
    const r = Math.floor(o);
    const l = Math.floor(a);
    const c = (r & 127) + 128 * (l & 127);
    const d = (c & -128) + ((r + 1) & 127);
    const h = o - r;
    const f = a - l;
    return (
      (s[c] * (1 - h) + s[d] * h) * (1 - f) +
      (s[(c + 128) & 16383] * (1 - h) + s[(d + 128) & 16383] * h) * f
    );
  }
  for (let o = 0; o < 2; o += 1) {
    let a = function (l: number, c: number, d: number, h: number, f: number, u: number): void {
      if (l < 0 || l >= Os || c < 0 || c >= mo) return;
      const p = (o * Os + l + c * Os * 2) * 4;
      i[p] = d;
      i[p + 1] = h;
      i[p + 2] = f;
      i[p + 3] = u * 255;
    };
    let r = function (l: number, c: number, d: number, h: number, f: boolean): void {
      for (let u = 0; u < h; u += 1) {
        const p = d + (t() - 0.5) * 1.48;
        const m = Math.cos(p);
        const g = Math.sin(p);
        const y = 3 + t() * 6;
        for (let b = 0; b < y; b += 1) {
          l += m;
          c += g;
          const w = Math.floor(l);
          const x = Math.floor(c);
          a(w + 1, x + 1, 158, 144, 128, 0.28 + t() * 0.22);
          a(w, x, 19, 22, 31, 0.63 + t() * 0.29);
        }
        if (f && u === 2) r(l, c, p + (t() > 0.5 ? 0.94 : -0.94), 3, false);
      }
    };
    for (let l = 0; l < mo; l += 1) {
      for (let c = 0; c < Os; c += 1) {
        const d = c + 0.5 - Os / 2;
        const h = l + 0.5 - mo / 2;
        const f = Math.max(0, Math.abs(h) - 79.36);
        const u = Math.sqrt(d * d + f * f) - 34.56;
        if (u > 58) continue;
        const p = c + o * 43;
        const m = n(p * 0.065, l * 0.065);
        const g = n(p * 0.26, l * 0.26);
        const y = t() - 0.5;
        const b = m * 39 + g * 34 + y * 52;
        const w = u + m * 5 + g * 4 + y * 1.9;
        if (w > 0) {
          const C = 1 - smoothstep(w + m * 27 + g * 15, 4, 46);
          const z = 151 + b * 0.82 + Math.max(0, 1 - w / 3) * 62;
          const k = C * Math.max(0, 0.41 + g * 0.7 + y * 0.52);
          a(c, l, z + 9, z, z - 12, k);
          continue;
        }
        const x = 1 - smoothstep(Math.abs(h - 16), 4, 32);
        const v = 44 + b * 0.6 + x * 18;
        const M = Math.max(0.15, 0.76 - 0.34 * x + g * 0.26 + y * 0.12);
        a(c, l, v - 3, v - 1, v + 6, M);
      }
    }
    for (let l = 0; l < 15; l += 1) {
      const c = l % 2 ? 1 : -1;
      r(Os / 2 + c * 39, mo / 2 - 95 + l * 13 + t() * 12, (c > 0 ? Math.PI : 0) + t() - 0.5, 6, l % 3 !== 0);
    }
    for (let l = 0; l < 630; l += 1) {
      const c = Math.floor(8 + t() * (Os - 16));
      const d = Math.floor(28 + t() * (mo - 56));
      const h = Math.sqrt((c - Os / 2) ** 2 + Math.max(0, Math.abs(d - mo / 2) - 79) ** 2) - 35;
      if ((h < 0 && t() < 0.74) || h > 52 || t() < h / 66) continue;
      const f = 1 + Math.floor(t() ** 4 * 4);
      const u = 70 + t() * 97;
      for (let p = -f; p <= f; p += 1) {
        const m = -Math.floor((f - Math.abs(p) * 0.65) * (0.55 + t() * 0.6));
        const g = Math.floor((f - Math.abs(p) * 0.52) * (0.54 + t() * 0.6));
        for (let y = m; y <= g; y += 1) {
          const b = y === m || p === f ? u + 31 : y === g || p === -f ? u * 0.43 : u;
          a(c + y, d + p, b + 6, b, b - 7, 0.72);
        }
      }
    }
  }
  Gs = new DataTexture(new Uint8Array(i.buffer), 2 * Os, mo, RGBAFormat);
  Gs.colorSpace = SRGBColorSpace;
  Gs.magFilter = NearestFilter;
  Gs.minFilter = LinearMipmapLinearFilter;
  Gs.generateMipmaps = true;
  Gs.anisotropy = 2;
  Gs.needsUpdate = true;
  return Gs;
}

/** Vendor `dk`: pavement dents / raised slabs (giant footprints). */
export class Pavement {
  scene: any;
  styles = new Map<string, any>();
  base: any;
  pieces: InstancedMesh[];
  index = 0;
  cursor = 0;
  cooldown = 0;
  live: any[] = [];
  growing: any[] = [];
  ring: any[] = [];
  wear: InstancedMesh;
  marks: [InstancedMesh, InstancedMesh];

  constructor(scene: any) {
    this.scene = scene;
    this.base = this.style();
    const t: any = new MeshLambertMaterial({ vertexColors: true });
    patchMaterial(t);
    this.pieces = [Zd(515, 5), Zd(96, 6)].map((s) => {
      const n = k4(scene, s, t, 480);
      n.castShadow = true;
      n.receiveShadow = true;
      n.setColorAt(0, Ud);
      n.instanceColor?.setUsage(DynamicDrawUsage);
      return n;
    });
    this.wear = this.base.wear;
    this.marks = this.base.marks;
    this.clear();
  }

  style(shoe?: any): any {
    const t = nk(shoe);
    if (!t && this.base) return this.base;
    const s = this.styles.get(t);
    if (s) {
      this.styles.delete(t);
      this.styles.set(t, s);
      return s;
    }
    const n = t ? ak(shoe) : null;
    if (!n && this.base) return this.base;
    const o: any = {
      profile: n,
      wear: hk(this.scene, n),
      refs: 0,
      marks: [Vd(this.scene, 8379, n), Vd(this.scene, 72813, n)],
      worn: [],
      marked: [[], []],
    };
    if (n) {
      this.styles.set(t, o);
      if (this.styles.size > 12) this.retire(this.styles.keys().next().value as string);
    }
    return o;
  }

  retire(key: string): void {
    const t = this.styles.get(key);
    if (!t) return;
    this.styles.delete(key);
    for (const s of t.worn) this.ring[s.slot] = null;
    this.growing = this.growing.filter((s) => s.style !== t);
    for (const s of [t.wear, ...t.marks]) {
      s.removeFromParent();
      s.dispose();
      s.geometry.dispose();
      (s.material as any).dispose();
    }
    t.retired = true;
    if (!t.refs) t.profile?.map?.dispose();
    if (this.wear === t.wear) {
      this.wear = this.base.wear;
      this.marks = this.base.marks;
    } else if (this.marks === t.marks) {
      this.marks = this.base.marks;
    }
  }

  raised(point: { x: number; y: number; z: number }, yaw: number, size: number, shoe?: any): Mesh | null {
    const o = this.style(shoe);
    if (!o.profile) return null;
    const { w: a, d: r, map: l } = o.profile;
    const c = new PlaneGeometry(size * a, size * r).rotateX(-PI * 0.5);
    const d = c.attributes.uv;
    for (let p = 0; p < d.count; p += 1) d.setXY(p, 0.5 * d.getX(p), 1 - d.getY(p));
    const h: any = new MeshBasicMaterial({
      map: l,
      transparent: true,
      depthWrite: false,
      opacity: 0.86,
      alphaTest: 0.026,
      polygonOffset: true,
      polygonOffsetFactor: -0.18,
      polygonOffsetUnits: -1,
    });
    o.refs += 1;
    const f = (): void => {
      h.removeEventListener("dispose", f);
      o.refs -= 1;
      if (!o.refs && o.retired) l.dispose();
    };
    h.addEventListener("dispose", f);
    const u = new Mesh(c, h);
    u.position.copy(point as any);
    u.rotation.y = yaw;
    return u;
  }

  clear(): void {
    for (const e of [...this.styles.keys()]) this.retire(e);
    this.index = 0;
    this.cursor = 0;
    this.cooldown = 0;
    this.live = [];
    this.growing = [];
    this.ring = [];
    this.wear = this.base.wear;
    this.marks = this.base.marks;
    this.base.worn.length = 0;
    this.base.marked[0].length = 0;
    this.base.marked[1].length = 0;
    for (const e of [this.wear, ...this.marks, ...this.pieces]) e.count = 0;
  }

  recycle(entry: any): void {
    const t = entry.style;
    const s = entry.slot % 2;
    const n = (a: any[], r: InstancedMesh, l: string, c: string): void => {
      const d = a.pop();
      const h = entry[l];
      r.count = a.length;
      if (d === entry) return;
      const attr = r.geometry.attributes[c] as any;
      (r.instanceMatrix as any).copyAt(h, r.instanceMatrix, d[l]);
      attr.copyAt(h, attr, d[l]);
      r.instanceMatrix.needsUpdate = true;
      attr.needsUpdate = true;
      a[h] = d;
      d[l] = h;
    };
    n(t.worn, t.wear, "w", "wear");
    n(t.marked[s], t.marks[s], "i", "reach");
    const o = this.growing.indexOf(entry);
    if (o >= 0) this.growing.splice(o, 1);
  }

  fracture(point: { x: number; z: number }, yaw: number, size: number, depth: number, power: number, kind: string, shoe?: any): void {
    if (kind === "grind" && this.cooldown > 0) return;
    this.cooldown = 0.53;
    const l = v4(Math.round(point.x * 23) ^ Math.imul(Math.round(point.z * 39), 65537) ^ Math.round(yaw * 100));
    const c = clamp(power + (kind === "walk" && power > 0.04 ? 0.14 : 0), 0, 1);
    const d = this.index++ % j1;
    const h = d % 2;
    if (this.ring[d]) this.recycle(this.ring[d]);
    const f = this.style(shoe);
    this.wear = f.wear;
    this.marks = f.marks;
    const u = this.marks[h];
    const p = u.count++;
    const m = this.wear.count++;
    Oi.position.set(point.x, 0, point.z);
    Oi.rotation.set(0, yaw, 0);
    Oi.scale.set(size, 1, size);
    Oi.updateMatrix();
    this.wear.setMatrixAt(m, Oi.matrix);
    this.wear.instanceMatrix.needsUpdate = true;
    const g = this.wear.geometry.attributes.wear as any;
    g.setXY(m, h, c);
    g.needsUpdate = true;
    u.setMatrixAt(p, Oi.matrix);
    u.instanceMatrix.needsUpdate = true;
    const y = u.geometry.attributes.reach as any;
    y.setX(p, 0.32);
    y.needsUpdate = true;
    const b = {
      slot: d,
      style: f,
      w: m,
      reach: y,
      i: p,
      age: 0,
      span: clamp(0.57 + (depth / size) * 3.7, 0.89, 2.05),
    };
    this.ring[d] = b;
    this.growing.push(b);
    f.worn.push(b);
    f.marked[h].push(b);
    const w = f.profile?.edge ?? L5;
    const x = Math.cos(yaw);
    const v = Math.sin(yaw);
    const M = 21 + Math.round(c * 9);
    const C = M + 16 + Math.round(c * 31);
    for (let A = 0; A < C; A += 1) {
      const T = A < M;
      const I = w(T ? (A + l() * 0.55) / M : l());
      const E = I.nx * x + I.nz * v;
      const L = I.nz * x - I.nx * v;
      const B = size * Math.sqrt(I.size ?? 1) * (T ? 0.013 + 0.011 * l() : 0.003 + 0.009 * l()) * (1 + 0.34 * c);
      const S = B * (T ? 0.5 + l() * 0.21 : 0.91 + l());
      const P = point.x + size * (x * I.x + v * I.z) + E * S;
      const N = point.z + size * (x * I.z - v * I.x) + L * S;
      const j = T ? 0.003 * size : depth * (0.14 + l() * 0.69);
      const q = this.pieces[this.cursor % 2];
      const R = Math.floor(this.cursor++ / 2) % (q.instanceMatrix.count || 480);
      const H = {
        mesh: q,
        slot: R,
        x: P,
        z: N,
        dx: E * j,
        dz: L * j,
        w: B,
        d: B * (0.55 + 0.62 * l()),
        thick: B * (0.18 + 0.19 * l()),
        tilt: T ? 0.2 + l() * 0.55 : (l() - 0.5) * 0.42,
        yaw: Math.atan2(E, L) + (l() - 0.5) * 0.68,
        spin: (l() - 0.5) * (T ? 0.6 : 8),
        roll: (l() - 0.5) * (T ? 0.27 : 0.6),
        age: 0,
        flight: T ? 0.21 + l() * 0.16 : 0.36 + l() * 0.35 + c * 0.21,
        height: size * (T ? 0.003 + l() * 0.006 : 0.013 + l() * 0.046) * (1 + c),
      };
      q.count = Math.max(q.count, R + 1);
      q.setColorAt(R, Ud.set(Fd(P, N) ? (Hd(P, N) ? 9663307 : ck) : lk).multiplyScalar(0.69 + l() * 0.69));
      if (q.instanceColor) q.instanceColor.needsUpdate = true;
      this.live.push(H);
      this.pose(H, 0);
    }
    const z = (this.pieces[0].instanceMatrix.count || 480) * 2;
    if (this.live.length > z) this.live.splice(0, this.live.length - z);
  }

  pose(entry: any, t: number): void {
    const s = Math.min(1, t);
    const n = s * (1.5 - 0.5 * s);
    const o = entry.x + entry.dx * n;
    const a = entry.z + entry.dz * n;
    const r = t <= 1 ? 4 * s * (1 - s) : 4 * (t - 1) * (1.24 - t);
    Oi.position.set(o, 0, a);
    Oi.scale.set(entry.w, entry.thick, entry.d);
    Oi.rotation.set(entry.tilt + entry.spin * (1 - s), entry.yaw + entry.spin * s, entry.roll, "YXZ");
    Oi.updateMatrix();
    const l = Oi.matrix.elements;
    let c = Number.POSITIVE_INFINITY;
    const hull = (entry.mesh.geometry as any).userData?.hull ?? [];
    for (const h of hull) c = Math.min(c, h[0] * l[1] + h[1] * l[5] + h[2] * l[9]);
    const d = Math.max(Math.abs(o - M1.value), Math.abs(a + M1.value)) < 154;
    l[13] =
      (d ? 0.065 : Hu(o, a) ? 0.19 : Fd(o, a) ? (Hd(o, a) ? 0.25 : 0.145) : -0.03) -
      c -
      entry.thick * 0.28 +
      entry.height * r;
    if (Math.max(Math.abs(o), Math.abs(a)) > Ea.value + 6) l[13] = -8;
    entry.mesh.setMatrixAt(entry.slot, Oi.matrix);
    entry.mesh.instanceMatrix.needsUpdate = true;
  }

  tick(dt: number): void {
    this.cooldown -= dt;
    for (let t = this.growing.length - 1; t >= 0; t -= 1) {
      const s = this.growing[t];
      const n = (s.age += dt) / 0.155;
      s.reach.setX(s.i, 0.32 + (s.span - 0.32) * clamp(n, 0, 1));
      s.reach.needsUpdate = true;
      if (n >= 1) this.growing.splice(t, 1);
    }
    for (let t = this.live.length - 1; t >= 0; t -= 1) {
      const s = this.live[t];
      const n = Math.min(1.24, (s.age += dt) / s.flight);
      this.pose(s, n);
      if (n >= 1.24) this.live.splice(t, 1);
    }
  }
}

// --- fire / smoke (`uk`) -----------------------------------------------------------------------
const QU = 18;
const R5 = 8;
const I2 = 10;
const IL = Math.PI * 2;
function Xr(i: number): number {
  const e = Math.sin(i * 27.174 + 4.31) * 42318.73;
  return e - Math.floor(e);
}
function fk(): DataTexture {
  const e = new Uint8Array(16384);
  for (let s = 0; s < 128; s += 1) {
    for (let n = 0; n < 128; n += 1) {
      let o = 0;
      for (let a = 4; a <= 64; a *= 2) {
        const r = (n * a) / 128;
        const l = (s * a) / 128;
        const c = Math.floor(r);
        const d = Math.floor(l);
        const h = smoothstep(r - c, 0, 1);
        const f = smoothstep(l - d, 0, 1);
        const u = (p: number, m: number): number => Xr((p % a) + (m % a) * a + a * a);
        o += (((u(c, d) * (1 - h) + u(c + 1, d) * h) * (1 - f) + (u(c, d + 1) * (1 - h) + u(c + 1, d + 1) * h) * f) * 2) / a;
      }
      e[s * 128 + n] = o * 255;
    }
  }
  const t = new DataTexture(e, 128, 128, RedFormat);
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function Kd(parent: any, smoke: boolean, field: Texture): { reset(): void; add(...a: number[]): void; draw(): void } {
  const s = QU * (smoke ? I2 : R5);
  const n: any = new InstancedBufferGeometry();
  n.copy(smoke ? new PlaneGeometry(2, 2) : new CylinderGeometry(0.5, 0.5, 1, 9, 10, true));
  const o = (d: string): InstancedBufferAttribute => {
    const h = new InstancedBufferAttribute(new Float32Array(s * 4), 4);
    h.setUsage(DynamicDrawUsage);
    n.setAttribute(d, h);
    return h;
  };
  const a = o("originSize");
  const r = o("shape");
  const l = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      field: { value: field },
      night: Ee.night,
      dusk: Ee.dusk,
    } as any,
    vertexShader: `
      #include <fog_pars_vertex>
      attribute vec4 originSize,shape;
      varying vec2 coord;
      varying vec3 layer;
      void main(){
        float scale=originSize.w;
        float phase=shape.w;
        ${
          smoke
            ? `
          float angle=shape.x;
          vec4 mvPosition=viewMatrix*vec4(originSize.xyz,1.);
          float eye=smoothstep(1.,max(5.,scale*3.5),-mvPosition.z);
          mvPosition.xy+=position.xy*scale*eye;
          coord=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*position.xy;
          layer=vec3(shape.z*eye*(1.-.65*abs(viewMatrix[1].z)),shape.y,phase);
        `
            : `
          // Rounded roots narrow into curling, wind-bent points. A true
          // volume keeps its silhouette from directly above a crushed car.
          float h=position.y+.5;
          float width=pow(max(0.,1.-h),.76)*(.83+.4*sin(h*5.4+phase*.68));
          vec2 bend=vec2(.28+.42*sin(phase-h*5.2),.32*cos(phase*.83-h*4.6))*h*h;
          vec3 p=originSize.xyz;
          p.xz+=scale*(width*position.xz+bend);
          p.y+=h*shape.x;
          vec4 mvPosition=viewMatrix*vec4(p,1.);
          float eye=smoothstep(.46,2.85,-mvPosition.z);
          vec3 n=normalize(vec3(position.x,.105+h*h*.22,position.z));
          vec2 right=vec2(viewMatrix[0].x,viewMatrix[2].x);
          coord=vec2(dot(position.xz,right)*.67+shape.y,h);
          layer=vec3(shape.z*eye,abs(dot(n,normalize(cameraPosition-p))),phase);
        `
        }
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D field;
      uniform float night,dusk;
      varying vec2 coord;
      varying vec3 layer;
      void main(){
        float alpha=layer.x;
        ${
          smoke
            ? `
          vec2 p=coord;
          float age=layer.y;
          vec2 flow=vec2(layer.z,-age*.29);
          float n=texture2D(field,p*.52+flow).r-.5;
          float fine=texture2D(field,p*.99-flow*.48).r-.5;
          float d=dot(p,p)+.83*n+.33*fine;
          alpha*=(1.-smoothstep(.31,.84,d))*(1.-smoothstep(.81,1.,dot(p,p)));
          float light=.39*p.y-.23*p.x+n+.32*fine;
          float rim=smoothstep(.28,.49,d)*smoothstep(-.26,.29,light);
          vec3 soot=mix(vec3(.028,.021,.033),vec3(.105,.105,.138),age);
          vec3 colour=soot+vec3(.044,.043,.051)*smoothstep(-.02,.055,light)
            +vec3(.057,.052,.058)*rim;
          colour*=1.-.54*night-.1*dusk;
        `
            : `
          float h=coord.y;
          float curl=texture2D(field,vec2(coord.x,h*.72-layer.z*.082)).r-.48;
          float core=1.-h+.55*layer.y+.86*curl;
          vec3 colour=mix(vec3(.42,.042,.014),vec3(.703,.128,.019),smoothstep(.46,.55,core));
          colour=mix(colour,vec3(.74,.32,.045),smoothstep(.94,1.03,core));
          colour=mix(colour,vec3(.74,.493,.129),smoothstep(1.33,1.43,core));
          colour*=1.-.47*night-.19*dusk;
          alpha*=smoothstep(0.,.12,h)*(1.-smoothstep(.79,1.,h));
        `
        }
        gl_FragColor=vec4(colour,alpha);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const c = new Mesh(n, l);
  c.frustumCulled = false;
  c.visible = false;
  c.renderOrder = smoke ? 2 : 1;
  c.name = smoke ? "Drifting smoke" : "Wreck flames";
  parent?.add?.(c);
  return {
    reset() {
      n.instanceCount = 0;
      c.visible = false;
    },
    add(d, h, f, u, p, m, g, y) {
      const b = n.instanceCount++;
      a.setXYZW(b, d, h, f, u);
      r.setXYZW(b, p, m, g, y);
    },
    draw() {
      c.visible = n.instanceCount > 0;
      if (!c.visible) return;
      for (const d of [a, r]) {
        const da = d as any;
        da.clearUpdateRanges?.();
        da.addUpdateRange?.(0, n.instanceCount * 4);
        d.needsUpdate = true;
      }
    },
  };
}

/** Vendor `uk`: building / car fire + drifting smoke. */
export class Fire {
  fire: { reset(): void; add(...a: number[]): void; draw(): void };
  smoke: { reset(): void; add(...a: number[]): void; draw(): void };
  sites: any[] = [];

  constructor(scene: any) {
    const t = fk();
    this.fire = Kd(scene, false, t);
    this.smoke = Kd(scene, true, t);
    this.clear();
  }

  start(x: number, y: number, z: number, scale: number, delay: number, part: any): void {
    const r = Xr(x + z * 9.71);
    if (this.sites.length >= QU) this.sites.shift();
    this.sites.push({
      x,
      y,
      z,
      scale,
      seed: r,
      part,
      t: -delay,
      burn: (part ? 6 : 10) + r * 3,
      drift: part ? 4.4 : 6.1,
    });
  }

  car(car: any): void {
    const t = car.length * 0.224;
    this.start(car.x + Math.sin(car.yaw) * t, 0.125, car.z + Math.cos(car.yaw) * t, car.width * 0.69, 0.055, car);
  }

  building(block: any): void {
    const t = Xr(block.x + block.z * 7.12) * IL;
    for (let s = 0; s < (block.floors >= 7 ? 3 : 2); s += 1) {
      const n = t + s * 2.48;
      const o = 3.4 + s * 1.64;
      const a = block.x + Math.cos(n) * o;
      const r = block.z + Math.sin(n) * o;
      this.start(a, wa(block, a, r) + 0.05, r, 3.05 - s * 0.42, 0.44 + s * 0.54, undefined);
    }
  }

  tick(e: number): void {
    this.fire.reset();
    this.smoke.reset();
    for (let t = this.sites.length - 1; t >= 0; t -= 1) {
      const s = this.sites[t];
      const { x: n, z: o, part: a, seed: r, scale: l, burn: c, drift: d } = s;
      const h = (s.t += e);
      if (h >= c + d) {
        this.sites.splice(t, 1);
        continue;
      }
      if (h <= 0) continue;
      const f = s.y + (a ? (1 - a.crushed) * a.height * 0.61 : 0);
      const u = smoothstep(h, 0, 0.74) * (1 - smoothstep(h, c * 0.66, c));
      if (u > 0) {
        for (let p = 0; p < R5; p += 1) {
          const m = Xr(p + r);
          const g = p * 2.4 + r * IL;
          const y = l * 0.157 * Math.sqrt(p);
          const b = h * (2.51 + m * 1.5) + g;
          if (p >= R5 - 2) {
            const v = (h * (0.61 + m * 0.1) + r + p * 0.48) % 1;
            const M = smoothstep(v, 0, 0.24) * (1 - smoothstep(v, 0.51, 1));
            const C = l * (0.23 - 0.13 * v) * u;
            this.fire.add(
              n + y * Math.cos(g) + v * l * (0.47 + 0.25 * Math.sin(b)),
              f + l * (0.83 + v * 1.65) * u,
              o + y * Math.sin(g),
              C,
              C * 2.1,
              m,
              0.84 * M * u,
              b,
            );
            continue;
          }
          const w = l * (0.89 - 0.045 * p) * (0.35 + 0.65 * u);
          const x = l * (1.55 - p * 0.126 + m * 0.5) * (0.22 + 0.78 * u);
          this.fire.add(n + y * Math.cos(g), f, o + y * Math.sin(g), w, x * (1 + 0.103 * Math.sin(b)), m, 0.94 * smoothstep(u, 0, 0.47), b);
        }
      }
      for (let p = 0; p < I2; p += 1) {
        const m = h / d - p / I2;
        if (m < 0) continue;
        const g = m - Math.floor(m);
        const y = h - g * d;
        if (y >= c) continue;
        const b = Xr(r + p + Math.floor(m) * I2);
        const w = l * g * (0.58 + 1.82 * g);
        const x = l * (0.52 + 1.06 * g) * (0.86 + 0.34 * b);
        const v = smoothstep(g, 0, 0.18) * (1 - smoothstep(g, 0.46, 1)) * (1 - smoothstep(y, c * 0.73, c));
        this.smoke.add(
          n + w + Math.sin(g * 6 + b * IL) * x * 0.34,
          f + l * (0.87 + g * (5.38 + b * 0.76)),
          o + w * 0.35 + Math.cos(g * 5 + b * IL) * x * 0.34,
          x,
          (b - 0.5) * 1.5 + g * (b - 0.5) * 1.2,
          g,
          0.74 * v,
          b,
        );
      }
    }
    this.fire.draw();
    this.smoke.draw();
  }

  clear(): void {
    this.sites.length = 0;
    this.fire.reset();
    this.smoke.reset();
  }
}

// --- pulse smoke (`bk`) -----------------------------------------------------------------------
const J5 = 32;
const PK = J5 * 6;
const GK = `
  attribute vec4 originSize;
  attribute vec4 shape;
  varying vec2 q;
  varying vec3 style;
  void main(){
    vec4 centre=modelViewMatrix*vec4(originSize.xyz,1.);
    float depth=max(0.,-centre.z);
    float nearFade=smoothstep(.25,3.45,depth);
    // Cap each puff at a small fraction of the viewport near the camera.
    float cap=shape.x>1.5?.015:.225;
    float span=min(originSize.w,cap*depth/projectionMatrix[1][1]);
    float c=cos(shape.w),s=sin(shape.w);
    vec2 v=position.xy;
    v.x*=shape.x<.5?.92:shape.x<1.5?1.09:.67;
    centre.xy+=mat2(c,s,-s,c)*v*span;
    gl_Position=projectionMatrix*centre;
    q=position.xy*2.;
    style=vec3(shape.xy,shape.z*nearFade);
  }`;
const YK = `
  varying vec2 q;
  varying vec3 style;
  // Curved, tapered tongues share a base but drift in opposite directions.
  float tongue(float x,float y,float width,float bend){
    float h=clamp(y,0.,1.);
    x-=bend*h*(1.45*h-.62);
    float w=width*(1.-h)*sqrt(smoothstep(0.,.27,h));
    return max(abs(x)-w,max(-y,y-1.));
  }
  float billow(vec2 p){
    float a=length(p-vec2(-.33,-.13))-.545;
    float b=length(p-vec2(.283,-.247))-.501;
    float c=length(p-vec2(.14,.294))-.582;
    float d=length(p-vec2(-.38,.336))-.404;
    return min(min(a,b),min(c,d));
  }
  void main(){
    float u=style.y,d,alpha=style.z;
    vec3 paint;
    if(style.x<.5){
      float y=q.y*.5+.48;
      float x=q.x-.22*y*sin(7.2*y-u*5.9);
      d=tongue(x,y,.602,-.38+.48*u);
      d=min(d,tongue(x+.312,(y-.048)*1.543,.371,-.535));
      d=min(d,tongue(x-.295,(y-.084)*1.33,.407,.472));
      float inner=min(tongue(x-.018,y*1.573,.351,.268),tongue(x+.236,y*2.94,.22,-.184));
      paint=mix(vec3(.226,.027,.022),vec3(.632,.097,.017),smoothstep(.003,.087,-d));
      paint=mix(paint,vec3(.777,.279,.049),smoothstep(-.026,.038,-inner));
    }else if(style.x<1.5){
      // Advect the middle of the puff faster than its outside. The offset
      // silhouettes create curled cel-shading without sampling a noise map.
      float twist=(1.-dot(q,q))*(.25+1.35*u);
      vec2 p=mat2(cos(twist),sin(twist),-sin(twist),cos(twist))*q;
      d=billow(p);
      float top=smoothstep(-.08,.04,billow(p+vec2(-.075,.19)));
      float shade=smoothstep(-.29,-.03,billow(p+vec2(.192,-.175)));
      paint=mix(vec3(.077,.070,.079),vec3(.029,.026,.035),shade);
      paint=mix(paint,vec3(.182,.166,.164),top*.86);
      alpha*=1.-smoothstep(-.28,.025,d);
    }else{
      d=max(abs(q.x)+abs(q.y)*.46-.856,abs(q.y+.13*q.x)-.784);
      paint=vec3(.032,.019,.022);
    }
    float aa=clamp(fwidth(d),.012,.24);
    gl_FragColor=vec4(paint,alpha*(1.-smoothstep(-aa,aa,d)));
    #include <colorspace_fragment>
  }`;

/** Vendor `bk`: impact pulse smoke (instanced quads). */
export class Impacts {
  originSize: InstancedBufferAttribute;
  shape: InstancedBufferAttribute;
  mesh: Mesh;
  pool: any[];
  cursor = 0;

  constructor(scene: any) {
    const t = new InstancedBufferGeometry();
    t.setIndex([0, 1, 2, 0, 2, 3]);
    t.setAttribute("position", new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    const s = (a: string): InstancedBufferAttribute => {
      const r = new InstancedBufferAttribute(new Float32Array(PK * 4), 4).setUsage(DynamicDrawUsage);
      t.setAttribute(a, r);
      return r;
    };
    this.originSize = s("originSize");
    this.shape = s("shape");
    const n = new ShaderMaterial({
      vertexShader: GK,
      fragmentShader: YK,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
    });
    const o = (this.mesh = new Mesh(t, n));
    o.name = "Pulse smoke";
    o.frustumCulled = false;
    o.renderOrder = 4;
    scene?.add?.(o);
    this.pool = Array.from({ length: J5 }, () => ({ point: new Vector3(), out: new Vector3() }));
    this.clear();
  }

  clear(): void {
    this.mesh.visible = false;
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = 0;
    this.cursor = 0;
    for (const e of this.pool) e.active = false;
  }

  strike(point: Vector3, dir: Vector3, size: number, strong = false): void {
    const o = clamp(size * 0.087, 2.06, 5.65) * (strong ? 1.34 : 1);
    let a = 0;
    for (const l of this.pool) {
      if (!l.active || l.point.distanceToSquared(point) > o * o * 0.44) continue;
      if (!strong && l.t < 0.077) return;
      if (l.t < 0.42) a += 1;
    }
    const r = this.pool[this.cursor++ % J5];
    r.point.copy(point);
    r.out.copy(dir).normalize().negate();
    r.size = o;
    r.life = strong ? 0.935 : 0.735;
    r.t = 0;
    r.active = true;
    r.weight = strong ? 1 : 1 / (1 + 0.41 * a);
    r.phase = this.cursor * 2.399963;
    r.strong = strong;
    this.tick(0);
  }

  quad(e: number, t: number, s: number, n: number, o: number, a: number, r: number, l: number): void {
    const geo = this.mesh.geometry as InstancedBufferGeometry;
    const c = geo.instanceCount++;
    this.originSize.setXYZW(c, e, t, s, n);
    this.shape.setXYZW(c, o, a, r, l);
  }

  tick(e: number): void {
    const t = this.mesh;
    const geo = t.geometry as InstancedBufferGeometry;
    geo.instanceCount = 0;
    for (const s of this.pool) {
      if (!s.active) continue;
      s.t += e;
      if (s.t >= s.life) {
        s.active = false;
        continue;
      }
      const { point: n, out: o, phase: a, size: r, weight: l } = s;
      const c = s.t / s.life;
      const d = Math.sin(a);
      const h = r * (0.085 + 0.243 * c);
      const f = n.x + h * o.x;
      const u = n.y + h * o.y;
      const p = n.z + h * o.z;
      for (let y = 0; y < 2; y += 1) {
        const b = (c - 0.038 - y * 0.169) / (0.793 + y * 0.165);
        if (b < 0 || b >= 1) continue;
        const w = a + 2.92 * y + b * 3.68;
        const x = r * (0.136 + 0.193 * b);
        const v = (y ? 0.38 : 0.53) * l * smoothstep(b, 0, 0.23) * (1 - smoothstep(b, 0.31, 1));
        this.quad(
          f + Math.cos(w) * x + r * 0.22 * b,
          u + r * (0.317 + 1.172 * b),
          p + Math.sin(w) * x,
          r * (0.498 + 0.89 * b),
          1,
          b,
          v,
          0.43 * d + (y ? -1 : 1) * b * 0.69,
        );
      }
      const m = c / 0.391;
      if (m < 1) {
        const y = 0.72 + 0.28 * smoothstep(m, 0, 0.19) - 0.42 * smoothstep(m, 0.35, 1);
        const b = 0.934 * Math.sqrt(l) * (0.45 + 0.55 * smoothstep(m, 0, 0.15)) * (1 - smoothstep(m, 0.31, 1));
        this.quad(f, u + r * (0.167 + 0.313 * m), p, r * y, 0, m, b, 0.173 * d);
      }
      const g = c / 0.726;
      if (g < 1) {
        for (let y = 0; y < (s.strong ? 3 : 2); y += 1) {
          const b = a + y * 2.4;
          const w = r * (0.23 + g * (0.53 + y * 0.104));
          const x = 0.048 + g * (1.54 + 0.479 * Math.sin(b) - 1.878 * g);
          this.quad(
            f + Math.cos(b) * w,
            u + r * x,
            p + Math.sin(b) * w,
            r * (0.072 - 0.028 * g),
            2,
            g,
            0.808 * l * smoothstep(g, 0, 0.17) * (1 - smoothstep(g, 0.52, 1)),
            b + 7.92 * g,
          );
        }
      }
    }
    t.visible = geo.instanceCount > 0;
    if (t.visible) {
      this.originSize.needsUpdate = true;
      this.shape.needsUpdate = true;
    }
  }
}

// --- textures + helpers for Rk stamp ----------------------------------------------------------
const Qd = Vector3;
const p3 = new PlaneGeometry(1, 1);

function M4(draw: (ctx: any) => void): Texture {
  if (typeof document === "undefined") {
    const tex = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const e = document.createElement("canvas");
  e.width = e.height = 256;
  const t = e.getContext("2d")!;
  draw(t);
  return new CanvasTexture(e);
}

const Pk = M4((i) => {
  i.fillStyle = "white";
  i.beginPath();
  i.ellipse(128, 128, 57, 112, 0, 0, 2 * Math.PI);
  i.fill();
});
const Ik = M4((i) => {
  let e = 81425;
  const t = (): number => (e = (Math.imul(e, 1664525) + 1013904223) >>> 0) / 4294967296;
  const s = (n: number, o: number, a: number, r: number): void => {
    const l = i.createRadialGradient(n, o - a * 0.19, a * 0.13, n, o, a);
    l.addColorStop(0, "rgba(255,249,228," + r + ")");
    l.addColorStop(0.55, "rgba(234,229,228," + r * 0.87 + ")");
    l.addColorStop(0.79, "rgba(160,156,172," + r * 0.43 + ")");
    l.addColorStop(1, "rgba(155,158,164,0)");
    i.fillStyle = l;
    i.fillRect(n - a, o - a, 2 * a, 2 * a);
  };
  s(128, 128, 126, 0.87);
  for (let n = 0; n < 58; n += 1) {
    const o = n * 2.4;
    const a = Math.sqrt(t()) * 93;
    s(128 + a * Math.cos(o), 128 + a * Math.sin(o), Math.min(127 - a, 13 + t() * 59), 0.24 + t() * 0.33);
  }
});
const z4 = (typeof document !== "undefined" && typeof window !== "undefined"
  ? new TextureLoader().load("./ash.jpg")
  : new Texture()) as Texture;
const Ek = M4((i) => {
  i.fillStyle = "black";
  i.fillRect(0, 0, 256, 256);
  const e = i.createRadialGradient(128, 128, 0, 128, 128, 122);
  e.addColorStop(0, "white");
  e.addColorStop(0.35, "#aaa");
  e.addColorStop(0.77, "#111");
  e.addColorStop(1, "black");
  i.fillStyle = e;
  i.fillRect(0, 0, 256, 256);
  i.strokeStyle = "#eee";
  i.lineCap = "round";
  const t = (s: number, n: number, o: number, a: number, r: number): void => {
    for (let l = a; l > 0; l -= 1) {
      const c = o + Qs() * 1.34 - 0.67;
      i.lineWidth = 0.45 + (r * l) / a;
      i.beginPath();
      i.moveTo(s, n);
      s += Math.cos(c) * 10;
      n += Math.sin(c) * 10;
      i.lineTo(s, n);
      i.stroke();
      if (r > 1 && l === 5) t(s, n, o + (Qs() > 0.5 ? 0.8 : -0.8), 4, 0.68);
    }
  };
  for (let s = 0; s < 15; s += 1) t(128, 128, 2.4 * s, 7 + Math.floor(Qs() * 6), 1.82);
});
z4.colorSpace = SRGBColorSpace;
z4.anisotropy = 4;

function Lk(i: any): void {
  const e = `varying vec2 vDust;\n`;
  i.vertexShader =
    e +
    i.vertexShader.replace(
      "gl_Position = projectionMatrix * mvPosition;",
      `
    vec3 worldPos=cameraPosition+mvPosition.xyz*mat3(viewMatrix);
    vDust=vec2(worldPos.y,-mvPosition.z);
    gl_Position=projectionMatrix*mvPosition;`,
    );
  i.fragmentShader =
    e +
    i.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
    diffuseColor.a*=smoothstep(.12,1.24,vDust.x)*mix(.11,1.,smoothstep(.8,10.,vDust.y));
    #include <opaque_fragment>`,
    );
}

const M3_BASES = new Map<string, MeshBasicMaterial>();

function m3BaseFor(map: any, alphaMap: any, alphaTest: number): MeshBasicMaterial {
  const key = `${map ? map.uuid : "-"}|${alphaMap ? alphaMap.uuid : "-"}|${alphaTest}`;
  let base = M3_BASES.get(key);
  if (!base) {
    base = new MeshBasicMaterial({
      side: DoubleSide,
      depthWrite: false,
      transparent: true,
      map: map ?? null,
      alphaMap: alphaMap ?? null,
      alphaTest,
    });
    M3_BASES.set(key, base);
  }
  return base;
}

let m3WarmHolder: Group | null = null;

function warmM3Bases(scene: any): void {
  let root = scene;
  while (root?.parent) root = root.parent;
  if (!root || typeof root.add !== "function") return;
  if (!m3WarmHolder) {
    m3WarmHolder = new Group();
    m3WarmHolder.name = "m3-warm-holder";
    m3WarmHolder.visible = false;
    const combos: Array<{ map: any; alphaMap: any; alphaTest: number }> = [
      { map: null, alphaMap: null, alphaTest: 0 },
      { map: Pk, alphaMap: null, alphaTest: 0 },
      { map: z4, alphaMap: Ek, alphaTest: 0 },
    ];
    for (const c of combos) {
      const base = m3BaseFor(c.map, c.alphaMap, c.alphaTest);
      const m = new Mesh(p3, base);
      m.visible = false;
      m.frustumCulled = false;
      m3WarmHolder.add(m);
    }
  }
  // 挂在场景根而非 fxHost，宿主 dispose 不再连带释放共享 p3 / M3_BASES。
  if (m3WarmHolder.parent !== root) root.add(m3WarmHolder);
}

function m3(geometry: BufferGeometry, params: any): Mesh {
  const base = m3BaseFor(params.map ?? null, params.alphaMap ?? null, params.alphaTest ?? 0);
  const mat = base.clone();
  if (params.color !== undefined) mat.color.set(params.color);
  if (params.opacity !== undefined) mat.opacity = params.opacity;
  if (params.polygonOffset !== undefined) {
    mat.polygonOffset = !!params.polygonOffset;
    mat.polygonOffsetFactor = params.polygonOffsetFactor ?? 0;
    mat.polygonOffsetUnits = params.polygonOffsetUnits ?? 0;
  }
  const t: any = new Mesh(geometry, mat);
  t.rotation.x = -PI / 2;
  return t;
}

/** Vendor `Rk` (`zy`): destruction fx root. */
export class FxRoot {
  scene: any;
  audio: any;
  group = new Group();
  transient: any[] = [];
  prints: any[] = [];
  sprites: any[] = [];
  rubble: Rubble;
  ready: Promise<any>;
  shake = 0;
  guide: Guide;
  mark: any;
  pavement: Pavement;
  fire: Fire;
  impacts: Impacts;
  sparkles: Sparkles;
  wrecks: Wrecks;
  comets: Comets;

  constructor(scene: any, audio?: any, city?: any, opts?: { rubbleOptions?: any }) {
    this.scene = scene;
    this.audio = audio;
    this.group.frustumCulled = false;
    scene?.add?.(this.group);
    warmM3Bases(scene);
    this.rubble = new Rubble(this, city, opts?.rubbleOptions);
    this.ready = this.rubble.ready;
    this.shake = 0;
    this.guide = new Guide();
    scene?.add?.(this.guide);
    this.mark = this.guide.soles[1];
    this.pavement = new Pavement(scene);
    this.fire = new Fire(scene);
    this.impacts = new Impacts(scene);
    this.sparkles = new Sparkles(scene);
    this.wrecks = new Wrecks(scene);
    this.comets = new Comets(scene, audio);
  }

  aim(e: any, t: number, s: number, n: number, o: boolean, a: number, r: number, l: any, c: any): void {
    this.guide.aim(e, t, s, n, o, a, r, l, c);
  }

  cloud(point: Vector3 | any, size: number, color = 14930617, dx = 0, dz = 0): void {
    if (this.sprites.length > 70) return;
    const a = new Sprite(
      new SpriteMaterial({
        map: Ik,
        transparent: true,
        depthWrite: false,
        color,
        rotation: Qs() * 1.65 - 0.82,
      }),
    );
    a.material.onBeforeCompile = Lk;
    a.position.copy(point);
    a.scale.setScalar(size * 0.7);
    a.material.opacity = 0.41;
    this.group.add(a);
    this.sprites.push({
      m: a,
      size,
      life: 1,
      decay: 0.47 + 0.31 * Qs(),
      vx: Qs() * 2 - 0.6 + dx,
      vz: dz,
    });
  }

  crushTank(e: any, t: any): void {
    this.wrecks.add(e, t);
    this.audio?.play?.("impact", e);
    this.fire.start(e.x, e.y + 0.24, e.z, 0.72, 0.08, null);
    for (let o = 0; o < 3; o += 1) {
      this.cloud(e, 1.8, 6379624, Math.cos(o * 1.257) * 3, Math.sin(o * 1.257) * 3);
    }
  }

  stats(): Record<string, number> {
    return this.rubble.stats();
  }

  shatter(part: any, fell: boolean): void {
    if (part.kind === "ped") {
      this.sparkles.emit(part);
      return;
    }
    this.rubble.fracture(part, fell);
    if (part.kind === "car") {
      this.fire.car(part);
    } else if (!fell && part.kind === "wall") {
      this.audio?.play?.("wall", part);
      if (part.id % 3 === 0) this.audio?.play?.("glass", part, { delay: 0.068 });
    } else if (!fell && (part.kind === "slab" || part.kind === "roof")) {
      this.audio?.play?.("floor", part);
    }
  }

  strike(point: Vector3, dir: Vector3, size: number, strong: boolean): void {
    this.impacts.strike(point, dir, size, strong);
  }

  collapse(block: any, floor: number): void {
    this.rubble.collapse(block, floor);
    if (floor === 0) this.fire.building(block);
    const s = floor === block.failed;
    for (let a = 0; a < (s ? 11 : 3); a += 1) {
      const r = a * 2.4 + floor;
      const l = s ? 9.3 : 6.7;
      this.cloud(
        new Qd(block.x + Math.sin(r) * l, 0.72 + floor * 2.05, block.z + Math.cos(r) * l),
        4.8 + Qs() * 4.1,
        14733761,
        Math.sin(r) * 3.5,
        Math.cos(r) * 3.5,
      );
    }
    this.audio?.play?.(s ? "collapse" : "floor", { x: block.x, y: floor * 3.6, z: block.z });
    if (s) this.shake = Math.max(this.shake, 0.22);
  }

  stamp(point: any, yaw: number, size: number, depth: number, power: number, quiet = false, kind = "stomp", shoe: any = null): void {
    const c = shoe ? point.clone().set(point.x + shoe.x, point.y, point.z + shoe.z) : point;
    const d = this.rubble.city?.tide?.water;
    if (d && (kind === "jump" ? d.at(point.x, point.z) : d.strike(c, size, power, kind, this.audio))) return;
    const h = shoe?.yaw ?? yaw;
    const f = this.rubble.floor(c.x, c.z);
    const u = f + 0.021;
    if (kind !== "jump" && f < 0.3) {
      const w = kind === "landing";
      this.pavement.fracture(c, h, size, w ? size * 0.2 : depth, w ? 1 : power, w ? "jump" : kind, shoe);
    }
    if (f >= 0.3 && power > 0.18) {
      const w: any = m3(p3, {
        map: z4,
        alphaMap: Ek,
        opacity: Math.min(0.93, 0.5 + power * 0.45),
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      w.rotation.order = "YXZ";
      w.rotation.y = Qs() * 6.28;
      const x = size * 0.19 + depth * 0.89;
      w.scale.set(x, x, 1);
      w.position.set(point.x, u - 0.011, point.z);
      this.group.add(w);
      this.prints.push(w);
    }
    if (f >= 0.3 && kind !== "jump") {
      let w = shoe ? this.pavement.raised({ x: c.x, y: u, z: c.z }, h, size, shoe) : null;
      if (!w) {
        w = m3(p3, { map: Pk, color: 2366243, opacity: 0.65 });
        w.rotation.order = "YXZ";
        w.rotation.y = h;
        w.scale.set((shoe?.width || 0.096) * size, (shoe?.length || 0.195) * size, 1);
        w.position.copy(c);
        w.position.y = u;
      }
      this.group.add(w);
      this.prints.push(w);
    }
    while (this.prints.length > 88) this.remove(this.prints.shift());
    if (kind === "landing") return;
    const p = m3(new RingGeometry(0.91, 1, 72), { color: 16771522, opacity: 0.82 });
    p.position.copy(point);
    p.position.y += 0.26;
    this.transient.push({ m: p, r: 1.38 * depth, life: 1 });
    this.group.add(p);
    for (let w = 0; w < 5 + power * 10; w += 1) {
      const x = Qs() * 6.28;
      this.cloud(
        new Qd(point.x + Math.cos(x) * depth * 0.78, point.y + 0.53, point.z + Math.sin(x) * depth * 0.78),
        1.6 + depth * (0.27 + Qs() * 0.26),
        15063241,
        Math.cos(x) * depth * 0.37,
        Math.sin(x) * depth * 0.37,
      );
    }
    if (!quiet) this.audio?.stomp?.(power, point, kind);
  }

  remove(e: any): void {
    e.removeFromParent();
    e.material?.dispose?.();
    if (e.geometry !== p3 && !e.isSprite) e.geometry?.dispose?.();
  }

  clear(): void {
    for (const e of [...this.prints, ...this.sprites.map((t) => t.m), ...this.transient.map((t) => t.m)]) {
      this.remove(e);
    }
    this.prints = [];
    this.sprites = [];
    this.transient = [];
    this.rubble.clear();
    this.pavement.clear();
    this.impacts.clear();
    this.fire.clear();
    this.sparkles.clear();
    this.wrecks.clear();
    this.comets.clear();
    this.shake = 0;
    this.guide.visible = false;
  }

  tick(e: number): void {
    this.shake *= Math.exp(-e * 6.8);
    this.comets.tick(e);
    this.pavement.tick(e);
    this.impacts.tick(e);
    this.fire.tick(e);
    this.sparkles.tick(e);
    this.wrecks.tick(e);
    this.rubble.tick(e);
    for (const t of [this.sprites, this.transient]) {
      for (let s = t.length - 1; s >= 0; s -= 1) {
        const n = t[s];
        const o = n.m;
        n.life -= e * (n.decay || 2.2);
        if (n.life <= 0) {
          this.remove(o);
          t.splice(s, 1);
          continue;
        }
        if (n.size) {
          o.position.x += n.vx * e * n.life;
          o.position.z += n.vz * e * n.life;
          o.position.y += e * n.size * 0.34;
          o.material.rotation += e * 0.11;
          o.scale.setScalar(n.size * (2.26 - 1.56 * n.life));
        } else {
          o.scale.setScalar(n.r * (1 - n.life ** 2));
        }
        o.material.opacity = n.life * (n.size ? 0.48 : 0.66);
      }
    }
  }
}

/** Vendor class name aliases. */
export const Rk = FxRoot;
export const dk = Pavement;
export const uk = Fire;
export const bk = Impacts;
