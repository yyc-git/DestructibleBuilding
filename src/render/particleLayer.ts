import * as THREE from "three";
import { ParticleSystem } from "../particle/core/particle-system";
import type { SystemInstance } from "../particle/core/particle-system";
import { createEffectView } from "../particle/render/effect-view";
import type { EffectView } from "../particle/render/effect-view";
import { TEXTURES } from "../particle/core/kinds";
import type { EffectDef } from "../particle/core/schema";
import type { ParticleRoll } from "../core/particleRandom";

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x * 374761393 + y * 668265263 + seed * 1442695041, 1274126177);
  n = n ^ (n >>> 13);
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number): number {
  return valueNoise(x, y, 1) * 0.5 + valueNoise(x * 2, y * 2, 2) * 0.3 + valueNoise(x * 4, y * 4, 3) * 0.2;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function buildCanvas(name: string): HTMLCanvasElement {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / (size - 1)) * 2 - 1;
      const v = (y / (size - 1)) * 2 - 1;
      const r = Math.min(1, Math.sqrt(u * u + v * v));
      let alpha = 0;
      if (name === TEXTURES.smokePuff) {
        const fall = clamp01(1 - r);
        const n = 0.55 + 0.45 * fbm(u * 2.5 + 4, v * 2.5 + 4);
        alpha = fall * fall * n * 0.85;
      } else if (name === TEXTURES.spark) {
        alpha = clamp01(Math.exp(-r * 5) * 0.85 + Math.exp(-r * 12) * 0.15);
      } else {
        const fall = clamp01(1 - r);
        alpha = fall * fall;
      }
      const i = (y * size + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(clamp01(alpha) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export class ProceduralTextures {
  private readonly cache = new Map<string, THREE.CanvasTexture>();

  get(name: string): THREE.CanvasTexture {
    const existing = this.cache.get(name);
    if (existing) return existing;
    const canvas = buildCanvas(name);
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    this.cache.set(name, texture);
    return texture;
  }

  dispose(): void {
    for (const tex of this.cache.values()) tex.dispose();
    this.cache.clear();
  }
}

const MAX_INSTANCES = 48;
const EVICT_COUNT = 8;
// P3（D4=A）：全局 alive 上限 ≤6000 + 每帧即时 burst 预算，超限按预算裁剪/分帧（preset/颜色/生命周期不变）
const ALIVE_CAP = 6000;
const FRAME_SPAWN_BUDGET = 240;
const MAX_PENDING_ROLLS = 24;

/** 单个 effect 一生最多产生的粒子数上界（start burst + tick 发射）；duration<=0 且 rate>0 视为无界。 */
function effectPlanned(burst: number, rate: number, duration: number): number {
  if (rate > 0) {
    if (!(duration > 0)) return Number.POSITIVE_INFINITY;
    return Math.max(0, Math.floor(burst)) + Math.ceil(rate * (duration + 0.1)) + 1;
  }
  return Math.max(0, Math.floor(burst));
}

function fitEffectParams(
  params: Record<string, unknown>,
  maxPlanned: number,
  maxBurst: number,
): { params: Record<string, unknown>; planned: number; burst: number } | null {
  if (maxPlanned <= 0 || maxBurst <= 0) return null;
  const burst0 = Math.max(0, Math.floor(typeof params.burst === "number" ? params.burst : 0));
  const rate0 = Math.max(0, typeof params.rate === "number" ? params.rate : 0);
  const duration0 = Math.max(0, typeof params.duration === "number" ? params.duration : 0);
  let burst = Math.min(burst0, maxBurst);
  let rate = maxPlanned < 2 ? 0 : rate0;
  const planned0 = effectPlanned(burst, rate, duration0);
  if (!(planned0 <= maxPlanned)) {
    if (!Number.isFinite(planned0) || planned0 <= 0) {
      burst = 0;
      rate = 0;
    } else {
      const scale = maxPlanned / planned0;
      burst = Math.floor(burst * scale);
      rate = rate * scale;
    }
  }
  let guard = 0;
  while ((burst > 0 || rate > 0) && effectPlanned(burst, rate, duration0) > maxPlanned && guard < 32) {
    if (burst > 0) burst = Math.floor(burst * 0.9);
    else rate = rate * 0.5;
    guard += 1;
  }
  if (burst <= 0 && rate <= 0) return null;
  const planned = effectPlanned(burst, rate, duration0);
  if (!(planned <= maxPlanned) || burst > maxBurst) return null;
  return { params: { ...params, burst, rate }, planned, burst };
}

interface PendingRoll {
  roll: ParticleRoll;
  origin: [number, number, number];
  yaw: number;
  effectIndex: number;
}

export interface SpawnRecord {
  preset: string;
  origin: [number, number, number];
  seed: number;
  params: Record<string, unknown>;
  effects: Array<{ ref: string; type: string; params: Record<string, unknown> }>;
}

export class ParticleLayer {
  readonly textures = new ProceduralTextures();
  readonly system: ParticleSystem;
  private readonly scene: THREE.Scene;
  private readonly views = new Map<number, EffectView>();
  private readonly plannedByInstance = new Map<number, number>();
  private readonly pending: PendingRoll[] = [];
  private plannedTotal = 0;
  private frameBurstUsed = 0;
  droppedSpawns = 0;

  constructor(scene: THREE.Scene, resolveDef: (ref: string) => EffectDef | null) {
    this.scene = scene;
    this.system = new ParticleSystem(resolveDef);
    this.system.onCreate = (inst: SystemInstance) => {
      const view = createEffectView(inst.compiled, inst.runtime, this.textures, this.scene);
      this.views.set(inst.id, view);
    };
    this.system.onDispose = (inst: SystemInstance) => {
      const view = this.views.get(inst.id);
      if (view) {
        view.dispose();
        this.views.delete(inst.id);
      }
      const planned = this.plannedByInstance.get(inst.id);
      if (planned !== undefined) {
        this.plannedByInstance.delete(inst.id);
        this.plannedTotal = Math.max(0, this.plannedTotal - planned);
      }
    };
  }

  private evictOldest(): void {
    const victims = this.system.instances.splice(0, Math.min(EVICT_COUNT, this.system.instances.length));
    for (const inst of victims) {
      this.system.onDispose?.(inst);
      this.droppedSpawns += 1;
    }
  }

  spawnRoll(roll: ParticleRoll, origin: [number, number, number], yaw: number): SpawnRecord {
    if (this.pending.length >= MAX_PENDING_ROLLS) {
      this.droppedSpawns += 1;
    } else {
      this.pending.push({ roll, origin, yaw, effectIndex: 0 });
    }
    this.flushPending();
    return {
      preset: roll.preset,
      origin,
      seed: roll.seed,
      params: roll.effects[0]?.params ?? {},
      effects: roll.effects.map((e) => ({ ref: e.ref, type: e.type, params: e.params })),
    };
  }

  private flushPending(): void {
    while (this.pending.length > 0) {
      const cur = this.pending[0];
      let blocked = false;
      while (cur.effectIndex < cur.roll.effects.length) {
        const eff = cur.roll.effects[cur.effectIndex];
        const maxPlanned = ALIVE_CAP - this.plannedTotal;
        if (maxPlanned <= 0) {
          blocked = true;
          break;
        }
        const fit = fitEffectParams(eff.params, maxPlanned, FRAME_SPAWN_BUDGET);
        if (!fit) {
          cur.effectIndex += 1;
          this.droppedSpawns += 1;
          continue;
        }
        if (this.frameBurstUsed + fit.burst > FRAME_SPAWN_BUDGET) {
          blocked = true;
          break;
        }
        while (this.system.instances.length >= MAX_INSTANCES) this.evictOldest();
        const inst = this.system.spawnEffect(eff.ref, {
          origin: cur.origin,
          yaw: cur.yaw,
          seed: eff.seed,
          paramsOverride: fit.params,
        });
        if (!inst) {
          cur.effectIndex += 1;
          this.droppedSpawns += 1;
          continue;
        }
        const planned = Math.min(fit.planned, ALIVE_CAP - this.plannedTotal);
        this.plannedByInstance.set(inst.id, planned);
        this.plannedTotal += planned;
        this.frameBurstUsed += fit.burst;
        const view = this.views.get(inst.id);
        view?.sync(inst.runtime);
        cur.effectIndex += 1;
      }
      if (blocked) break;
      this.pending.shift();
    }
  }

  noteDropped(): void {
    this.droppedSpawns += 1;
  }

  tick(dt: number): void {
    if (!(dt > 0)) return;
    this.flushPending();
    this.system.tick(dt);
    for (const inst of this.system.instances) {
      const view = this.views.get(inst.id);
      if (view) view.sync(inst.runtime);
    }
    this.frameBurstUsed = 0;
  }

  clear(): void {
    this.system.clear();
    this.pending.length = 0;
    this.plannedByInstance.clear();
    this.plannedTotal = 0;
    this.frameBurstUsed = 0;
    // C1 🐛1：reset/clear 同时释放程序化贴图缓存（否则破坏场景后每轮叠加 CanvasTexture 计数，L1 往返 textures 涨）
    this.textures.dispose();
  }

  stats(): { alive: number; instances: number; activeRenderers: string[]; dropped: number } {
    const s = this.system.stats();
    return {
      alive: s.alive,
      instances: s.instances,
      activeRenderers: s.activeRenderers,
      dropped: s.dropped + this.droppedSpawns,
    };
  }

  dispose(): void {
    this.system.dispose();
    this.pending.length = 0;
    this.plannedByInstance.clear();
    this.plannedTotal = 0;
    this.frameBurstUsed = 0;
    this.views.clear();
    this.textures.dispose();
  }
}
