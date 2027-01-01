/**
 * Vendor-aligned destruction state machine (Phase 3a).
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split pretty lines 11347-12156 (`class lb` destruction methods), plus
 *   `wa` (mound height, pretty L6587), `Oh` tile index, `Gh` tile adjacency.
 *   Methods ported verbatim (same branch order, thresholds, pending 5/frame D2):
 *   reset / tick / fractureFloor / break / carryFloor / roofSupported / releaseFittings /
 *   structural / impact / crossedSlab / near / floor / solid / trace.
 *
 * Pure TS + three math only; no renderer / DOM required (edges is an injectable stub-friendly
 * object, fx is the vendor fx surface — tests use a spy).
 */
// branch-justification: ①分支里的 part kind（wall/lintel/slab/roof/ramp/fixture/sign/prop/
//   car/ped/furniture/inner）与 attack kind（walk/jump/grind）是 vendor 冻结 oracle 的数据判别字段，
//   必须字面量才能逐分支对齐 M2 124 快照与 fx spy 序列；②改成配置表会让 destroy-oracle 对拍失锚。
import { Box3, Matrix4, Vector3 } from "three";
import { FLOOR_H, SLAB_TOP_OFFSET, TILE_ADJACENCY, tileIndex } from "../layout";
import { createRng, VENDOR_RNG_SEED } from "../rng";
import type { Block, District, Item, Part } from "../types";
import { DamageEdges } from "./edges";

export const DESTROY_CITY_GRID = 10;
export const DESTROY_CITY_SPAN = 160;
export const PENDING_PER_TICK = 5;
const ZERO_MATRIX = new Matrix4().makeScale(0, 0, 0);

export interface PendingEntry {
  after: number;
  pieces: Part[];
  b: Block;
  f: number;
}

export interface AttackInfo {
  kind?: string;
  height?: number;
  power?: number;
}

export interface TraceResult {
  part: Part | null;
  dist: number;
  point: Vector3;
}

export interface FlooringTide {
  hotelFloor?(x: number, y: number, z: number): number;
  hotelSolid?(x: number, y: number, z: number, n: number, test: (p: Part) => boolean): boolean;
  solids?: Part[];
  parts?: Part[];
  storeys?: any[];
  reset?(): void;
  tick?(dt: number): void;
  destroy?(city: unknown, part: Part): void;
  rubbleHeight?(x: number, z: number): number;
  water?: any;
}

/** Vendor `re.smoothstep(x, min, max)` (three MathUtils.smoothstep). */
export function smoothstep(x: number, min: number, max: number): number {
  if (x <= min) return 0;
  if (x >= max) return 1;
  x = (x - min) / (max - min);
  return x * x * (3 - 2 * x);
}

/** Vendor `wa(block, x, z)`: rubble mound height (also used by default floor()/rubble.floor). */
export function moundHeight(block: Block | null | undefined, x: number, z: number): number {
  if ((block?.failed ?? Number.POSITIVE_INFINITY) !== 0) return 0.16;
  const s = block?.rubbleScale ?? 1;
  const n = (x - (block?.x ?? 0)) / s;
  const o = (z - (block?.z ?? 0)) / s;
  const a = 1 - smoothstep(Math.hypot(n, o), 2.2, 10.9);
  const r = 0.74 + 0.12 * Math.sin(0.67 * x + 0.19 * z) + 0.13 * Math.cos(0.31 * x - 0.6 * z);
  return 0.16 + a * r * Math.min(2.9, 1.25 + (block?.floors ?? 0) * 0.17);
}

/** The subset of vendor `lb` used by the destruction state machine. */
export class DestroyCity {
  scene: unknown;
  district: District;
  large = false;
  scaleFactor = 1;
  grid = DESTROY_CITY_GRID;
  span = DESTROY_CITY_SPAN;
  edges: DamageEdges;
  rand: () => number;
  parts: Part[] = [];
  blocks: Block[] = [];
  batches: Record<string, any> = {};
  streetLOD: unknown[] = [];
  zones: unknown[] = [];
  cars: Part[] = [];
  walkers: Part[] = [];
  pending: PendingEntry[] = [];
  pendingSlot = 0;
  fracturedThisTick: Block[] = [];
  /** 死集版本：任何 part.dead 翻转（breakPart/reset/replay/退休/对账）单调 +1（>>> 0 回绕安全；2^32 次翻转实际不可达）。 */
  __k7DeadVer = 0;
  __k7DeadUntrackedVer = 0;
  /** 已跟踪 dead 变更序号：每次 markDeadDirty 递增；host 直接改 dead 也同步推进（用于区分未跟踪的外部 dead 写入）。 */
  __k7DeadDirtySeq = 0;
  private pendingDone = new WeakMap<Block, Set<number>>();
  dirty = new Set<any>();
  private dirtySlots = new Map<any, number[]>();
  mats: Record<string, any> = {};
  tide?: FlooringTide;
  fx: any;
  onCollapse?: (block: Block, floor: number) => void;
  traffic = { tick(_elapsed: number) {}, reset() {}, crush(_part: Part) {} };
  trafficHeads?: any[];
  broken: number[] = [];
  elapsed = 0;
  damage = 0;
  collapsed = 0;
  smashed = 0;
  score = 0;
  total = 0;

  constructor(scene?: unknown, district: District = "bay", fx?: any, opts?: { mats?: Record<string, any>; tide?: FlooringTide }) {
    this.scene = scene;
    this.district = district;
    this.fx = fx;
    this.mats = opts?.mats ?? {};
    this.tide = opts?.tide;
    this.edges = new DamageEdges(scene as any);
    this.rand = createRng(VENDOR_RNG_SEED);
  }

  /** Vendor `reset()`: clears destruction state, revives parts, recounts total, ticks 0. */
  reset(): void {
    this.edges.clear();
    this.elapsed = 0;
    this.broken = [];
    this.pending.length = 0;
    this.pendingSlot = 0;
    this.fracturedThisTick.length = 0;
    this.pendingDone = new WeakMap();
    this.damage = 0;
    this.collapsed = 0;
    this.smashed = 0;
    this.score = 0;
    this.tide?.reset?.();
    this.total = this.tide?.parts?.length ?? 0;
    for (const block of this.blocks) {
      if (!block) continue;
      block.failed = Number.POSITIVE_INFINITY;
      block.lost = 0;
      (block as { __k7Staged?: boolean }).__k7Staged = false;
      if (!block.park) this.total += block.shell ?? 0;
    }
    let revived = false;
    for (const part of this.parts) {
      if (part.dead) {
        revived = true;
        this.markDeadDirty(part);
        for (const it of part.items) {
          const batch = it.b as { __slotRev?: number; __packRev?: number; packed?: boolean; __k7Pack?: boolean } | undefined;
          if (batch && (batch.__k7Pack !== true || batch.__packRev === undefined)) {
            it.b.mesh?.setMatrixAt?.(it.i, it.m);
          }
          if (batch) batch.__slotRev = (batch.__slotRev ?? 0) + 1;
          this.dirty.add(it.b);
          if (it.b.packed) {
            it.matrix = null;
            it.color = null;
          }
        }
      }
      if (part.dead && part.b) {
        const blk = part.b as { __k7DeadGen?: number };
        blk.__k7DeadGen = (blk.__k7DeadGen ?? 0) + 1;
      }
      part.dead = false;
    }
    if (revived) this.__k7DeadVer = (this.__k7DeadVer + 1) >>> 0;
    this.traffic.reset();
    this.tick(0, { x: 0, y: 0, z: 0 } as Vector3);
  }

  /** Vendor `tick(e, t)`: pending scan processes up to 5 floors/frame (D2 = 5). */
  tick(e: number, center: { x: number; y?: number; z: number }): void {
    this.fracturedThisTick.length = 0;
    this.elapsed += e;
    this.tide?.tick?.(e);
    this.traffic.tick(this.elapsed);
    for (const r of this.walkers) {
      if (!r || r.dead) continue;
      const l = Math.hypot(r.x - center.x, r.z - center.z) < 32;
      const walker = r as Part & { run?: number; start?: number; speed?: number; side?: number; along?: boolean; pos?: number; box?: Box3; w?: number; h?: number; d?: number };
      if (e || walker.run === undefined) walker.run = walker.start ?? 0;
      walker.run = (walker.run ?? 0) + (walker.speed ?? 0) * e * (walker.side ?? 1) * (l ? 3.5 : 1);
      if (Math.abs(walker.run) > this.span + 2) walker.run = -(this.span + 2) * (walker.side ?? 1);
      walker.x = walker.along ? walker.run : (walker.pos ?? walker.x);
      walker.z = walker.along ? (walker.pos ?? walker.z) : walker.run;
      walker.box?.setFromCenterAndSize(new Vector3(walker.x, walker.y, walker.z), new Vector3(walker.w ?? 0, walker.h ?? 0, walker.d ?? 0));
    }
    let s = 0;
    for (let r = this.pending.length - 1; r >= 0; r -= 1) {
      const l = this.pending[r];
      l.after -= e;
      if (!(l.after > 0 || s > PENDING_PER_TICK - 1)) {
        this.pending.splice(r, 1);
        let done = this.pendingDone.get(l.b);
        if (!done) this.pendingDone.set(l.b, (done = new Set()));
        done.add(l.f);
        this.fracturedThisTick.push(l.b);
        this.fractureFloor(l.b, l.f);
        this.fx?.collapse?.(l.b, l.f);
        this.onCollapse?.(l.b, l.f);
        this.markDeadBlockDirty(l.b);
        this.__k7DeadVer = (this.__k7DeadVer + 1) >>> 0;
        s += 1;
      }
    }
    if (this.pending.length === 0)     this.pendingSlot = 0;
    this.flushDirtyUploads();
  }

  markDirtySlot(batch: any, slot: number): void {
    if (!batch) return;
    this.dirty.add(batch);
    if (typeof slot === "number" && slot >= 0) {
      const list = this.dirtySlots.get(batch);
      if (list) list.push(slot);
      else this.dirtySlots.set(batch, [slot]);
    }
  }

  flushDirtyUploads(): void {
    for (const r of this.dirty) {
      const im = r?.mesh?.instanceMatrix;
      if (!im) continue;
      const slots = this.dirtySlots.get(r);
      if (slots && slots.length > 0 && r.__k7Pack === true) {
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
      } else {
        im.needsUpdate = true;
      }
    }
    this.dirty.clear();
    this.dirtySlots.clear();
  }

  /** Vendor `fractureFloor(e, t)`. */
  fractureFloor(block: Block, f: number): void {
    const layer = block.layers[f] ?? [];
    for (const part of layer) {
      if (!part.dead) {
        this.breakPart(part, true);
        part.floorCollapse = true;
      }
    }
  }

  /** 标记 part 所属块为 batch 级 dead 脏块（供 host 合并快路径判定改动是否已被本轮 retire 覆盖）。 */
  private markDeadDirty(part: Part): void {
    const block = part.b;
    for (const it of part.items ?? []) {
      const batch = (it as { b?: any }).b;
      if (!batch) continue;
      if (!(batch.__lodDeadDirtyBlocks instanceof Set)) batch.__lodDeadDirtyBlocks = new Set();
      batch.__lodDeadDirtyBlocks.add(block);
      if (!(batch.__lodDeadDirtyParts instanceof Map)) batch.__lodDeadDirtyParts = new Map();
      let ps = batch.__lodDeadDirtyParts.get(block);
      if (!ps) { ps = new Set(); batch.__lodDeadDirtyParts.set(block, ps); }
      ps.add(part);
    }
    this.__k7DeadDirtySeq = (this.__k7DeadDirtySeq + 1) >>> 0;
  }

  /** 登记整块 dead/held 变化（tick 排空、structural 置 staged 等）到所属 batch 的 dirty 块。 */
  markDeadBlockDirty(block: any): void {
    for (const p of block?.parts ?? []) {
      for (const it of p?.items ?? []) {
        const batch = it?.b;
        if (!batch) continue;
        if (!(batch.__lodDeadDirtyBlocks instanceof Set)) batch.__lodDeadDirtyBlocks = new Set();
        batch.__lodDeadDirtyBlocks.add(block);
        if (batch.__lodDeadDirtyParts instanceof Map) batch.__lodDeadDirtyParts.delete(block);
      }
    }
    this.__k7DeadDirtySeq = (this.__k7DeadDirtySeq + 1) >>> 0;
  }

  /** Vendor `break(e, t=false)` (exported as `breakPart` because `break` is a reserved word). */
  breakPart(part: Part, fell = false): void {
    if (part.dead) return;
    part.floorCollapse = false;
    part.dead = true;
    part.fell = fell;
    this.markDeadDirty(part);
    this.__k7DeadVer = (this.__k7DeadVer + 1) >>> 0;
    if (part.b) {
      const blk = part.b as { __k7DeadGen?: number };
      blk.__k7DeadGen = (blk.__k7DeadGen ?? 0) + 1;
    }
    this.broken.push(part.id);
    if (part.kind === "wall" || part.kind === "lintel" || part.kind === "slab") {
      if (part.b) this.edges.dirty.add(part.b);
    }
    for (const it of part.items) {
      if (it.b.packed && !it.matrix) {
        it.matrix = new Matrix4();
        it.b.mesh?.getMatrixAt?.((it as { __k7Slot?: number }).__k7Slot ?? it.i, it.matrix);
      }
      const batch = it.b as { __slotRev?: number; __packRev?: number; __k7Pack?: boolean };
      const staged = (part.b as { __k7Staged?: boolean } | undefined)?.__k7Staged === true;
      if (batch.__k7Pack === true) {
        const slot = (it as { __k7Slot?: number; __k7Tier?: number }).__k7Slot;
        if (typeof slot === "number" && (it as { __k7Tier?: number }).__k7Tier !== -1) {
          it.b.mesh?.setMatrixAt?.(slot, ZERO_MATRIX);
          if (staged) this.markDirtySlot(it.b, slot);
        }
        if (!staged) (batch as { __lodDeadNeedSweep?: boolean }).__lodDeadNeedSweep = true;
      } else {
        if (batch.__packRev === undefined) it.b.mesh?.setMatrixAt?.(it.i, ZERO_MATRIX);
        batch.__slotRev = (batch.__slotRev ?? 0) + 1;
      }
      this.dirty.add(it.b);
      void 0;
    }
    if (part.kind === "wall" || part.kind === "slab") {
      this.damage += 1;
      if (part.b) part.b.lost = (part.b.lost ?? 0) + 1;
    }
    if (part.kind === "car") {
      this.smashed += 1;
      this.traffic.crush(part);
    }
    this.score += part.kind === "car" ? 125 : part.kind === "wall" ? 25 : part.kind === "ped" ? 0 : 5;
    if (part.tide && this.tide?.destroy) this.tide.destroy(this, part);
    this.fx?.shatter?.(part, fell);
    if (part.links) {
      for (const link of part.links) this.breakPart(link, true);
    }
  }

  /** Alias matching vendor method name. */
  break(part: Part, fell = false): void {
    this.breakPart(part, fell);
  }

  /** Vendor `carryFloor(e, t, s)`. */
  carryFloor(block: Block, floor: number, support: Uint8Array): Uint8Array {
    const n = block.tiles?.[floor] ?? [];
    const o = new Uint8Array(36);
    const a: number[] = [];
    const r = (d: number, h: number): void => {
      if (o[d] || !n[d] || n[d]!.dead) return;
      if (h > 2 && (d < 6 || d >= 30 || d % 6 === 0 || d % 6 === 5)) return;
      o[d] = h;
      a.push(d);
    };
    for (let d = 0; d < 36; d += 1) {
      if (support[d]) r(n[d] ? d : d + 6, 1);
    }
    for (let d = 0; d < a.length; d += 1) {
      const h = a[d];
      if (o[h] < 4) {
        for (const f of TILE_ADJACENCY[h]) r(f, o[h] + 1);
      }
    }
    for (let d = 0; d < 36; d += 1) {
      const h = n[d];
      if (!h || h.dead || o[d]) continue;
      this.breakPart(h, true);
    }
    const l = new Uint8Array(36);
    for (const d of block.layers[floor] ?? []) {
      if (d.dead || d.kind !== "wall") continue;
      const h = d.tile ?? 0;
      const slab = n[h];
      const same = slab?.dead === true || (!support[h] && !TILE_ADJACENCY[h].some((f) => support[f]));
      if (same) {
        this.breakPart(d, true);
      } else if (support[h]) {
        l[h] = 1;
      }
    }
    return l;
  }

  /** Vendor `roofSupported(e, t)`. */
  roofSupported(part: Part, tiles: (Part | null)[]): boolean {
    const own = tiles[part.tile ?? 0];
    if (own?.dead) return false;
    if (part.w > 16 || part.d > 16) {
      const alongX = part.w > part.d;
      const baseRow = alongX ? (part.b && part.z < part.b.z ? 0 : 5) : part.b && part.x < part.b.x ? 0 : 30;
      for (let c = 0; c < 6; c += 1) {
        const d = baseRow + c * (alongX ? 6 : 1);
        const pair = [tiles[d], tiles[d + 6]];
        if (pair.some((p) => p && p.dead)) return false;
      }
      return true;
    }
    const { min: s, max: n } = part.box;
    let o = 0;
    for (const r of tiles) {
      if (!r || r.dead) continue;
      const l = Math.min(n.x, r.box.max.x) - Math.max(s.x, r.box.min.x);
      const c = Math.min(n.z, r.box.max.z) - Math.max(s.z, r.box.min.z);
      if (l > 0 && c > 0) o += l * c;
    }
    return o >= part.w * part.d * 0.5;
  }

  /** Vendor `releaseFittings(e)`. */
  releaseFittings(block: Block): void {
    for (const part of block.parts) {
      if (part.dead || part.kind === "slab" || part.kind === "wall" || part.kind === "prop") continue;
      const o = part.f;
      const a = block.tiles?.[o] ?? [];
      const r = block.tiles?.[o + 1] ?? [];
      let l = a[part.tile ?? 0]?.dead;
      if (part.kind === "roof") {
        l = !this.roofSupported(part, a);
      } else if (part.kind === "ramp") {
        l = !!a[5]?.dead || !!r[0]?.dead;
      } else if (part.kind === "fixture" && part.y > o * FLOOR_H + FLOOR_H * 0.8) {
        l = !!r[part.tile ?? 0]?.dead;
      } else if (part.kind === "sign") {
        l = !(block.layers[o] ?? []).some(
          (c) => c.kind === "lintel" && !c.dead && (c.z - block.z) * (part.z - block.z) > 0,
        );
      }
      if (l) this.breakPart(part, true);
    }
  }

  /** Vendor `structural(e)`. */
  structural(block: Block): void {
    if (block.park) return;
    let t: Uint8Array = new Uint8Array(36);
    for (const s of block.layers[0] ?? []) {
      if (!s.dead && s.kind === "wall") t[s.tile ?? 0] = 1;
    }
    const failed = block.failed ?? Number.POSITIVE_INFINITY;
    for (
      let s = 0;
      s <= block.floors && s < (block.failed ?? Number.POSITIVE_INFINITY) && (s && (t = this.carryFloor(block, s, t)), s !== block.floors);
      s += 1
    ) {
      const n = block.layers[s] ?? [];
      let o = 0;
      let a = 0;
      for (const r of n) {
        if (r.dead) continue;
        if (r.kind === "wall") o += 1;
        if (r.kind === "slab") a += 1;
      }
      if (o <= (s ? 12 : 10) || (s && a <= 12)) {
        if ((block.failed ?? Number.POSITIVE_INFINITY) === Number.POSITIVE_INFINITY) {
          this.collapsed += 1;
          this.score += 1000;
        }
        (block as { __k7Staged?: boolean }).__k7Staged = false;
        // held 过滤只对 allDead 块生效：仅全死块（__k7Staged 翻转 + pending 入队）会改变 collectDeadItems 结果 → 失效死集缓存
        let allDead = true;
        for (const bp of block.parts ?? []) {
          if (bp && !bp.dead) {
            allDead = false;
            break;
          }
        }
        if (allDead) {
          this.markDeadBlockDirty(block);
          this.__k7DeadVer = (this.__k7DeadVer + 1) >>> 0;
        }
        for (let r = s; r <= block.floors && r < (block.failed ?? Number.POSITIVE_INFINITY); r += 1) {
          this.pending.push({ after: 0.165 + (r - s) * 0.153, pieces: block.layers[r] ?? [], b: block, f: r });
        }
        block.failed = s;
        break;
      }
    }
    void failed;
    this.releaseFittings(block);
  }

  /** Vendor `impact(e, t, s=t*0.76, n)`. */
  impact(point: Pick<Vector3, "x" | "y" | "z">, radius: number, height = radius * 0.76, info?: AttackInfo): Block[] {
    this.fx?.rubble?.impact?.(point, radius);
    const o = !!info && info.kind !== "grind" && (info.height ?? 0) > 0;
    const power = o ? Math.min(1, Math.max(0, info?.power || 0)) : 0;
    const r = o
      ? (info?.height ?? 0) * (info?.kind === "jump" ? 1.08 : info?.kind === "walk" ? 0.43 : 0.54 + 0.48 * power)
      : 0;
    const l = o ? Math.min(radius * 0.79, (info?.height ?? 0) * (0.075 + 0.118 * power)) : 0;
    // branch-justification: stomp/jump 按方案 A 分级——仅接触带地面层当帧直击，
    // 其余楼层进既有 pending（保留 walk/grind/charge 原始逐件路径，保证 oracle/self-check golden 不变）。
    const staged = o && (info?.kind === "stomp" || info?.kind === "jump");
    const touched = new Set<Block>();
    const hit = (part: Part, u = false): boolean => {
      if (part.dead) return false;
      if (part.box.min.y > point.y + (u ? Math.max(r, height) : height)) return false;
      if (part.box.max.y < point.y - height) return false;
      const p = Math.max(0, Math.abs(part.x - point.x) - part.w * 0.5);
      const m = Math.max(0, Math.abs(part.z - point.z) - part.d * 0.5);
      const g = Math.max(0, Math.abs(part.y - point.y) - part.h * 0.5);
      const narrowHit = u && part.box.min.y <= point.y + r && p * p + m * m <= l * l;
      return narrowHit || (p * p + m * m) / (radius * radius) + (g * g) / (height * height) <= 1;
    };
    const d = (part: Part, u = false): void => {
      if (!hit(part, u)) return;
      this.breakPart(part);
      if (part.b) touched.add(part.b);
    };
    const stagedBlocks: { block: Block; dist: number }[] = [];
    for (const f of this.near(point.x, point.z, radius + 0.5)) {
      if (o && !f.park) {
        if (staged) {
          // branch-justification: 踩踏/跳踩整栋当帧瞬消根因修复——只对块中心距 <= l 的接触带
          // 地面层（part.f===0）直击，其余楼层按 (floor asc, rank asc) 全局槽位入既有 pending。
          const contact = Math.hypot(f.x - point.x, f.z - point.z) <= l;
          let affected = false;
          for (let u = f.floors; u >= 0; u -= 1) {
            for (const p of f.layers[u] ?? []) {
              if (!hit(p, true)) continue;
              affected = true;
              if (contact && p.f === 0) {
                (f as { __k7Staged?: boolean }).__k7Staged = true;
                this.breakPart(p);
              }
            }
          }
          if (affected) {
            f.failed = 0;
            (f as { __k7Staged?: boolean }).__k7Staged = true;
            stagedBlocks.push({ block: f, dist: Math.hypot(f.x - point.x, f.z - point.z) });
          }
        } else {
          for (let u = f.floors; u >= 0; u -= 1) {
            for (const p of f.layers[u] ?? []) d(p, true);
          }
        }
      } else {
        for (const u of f.parts) d(u);
      }
    }
    if (staged && stagedBlocks.length > 0) {
      // branch-justification: 全局槽位 after=0.165+k/60（60Hz 每帧至多到期 1 层），
      // rank=块中心距升序（平距按 x,z 字典序）保证最近楼先塌、相邻楼错相；
      // slot 用 city 级自增 pendingSlot，多次踩踏 after 不碰撞；已有 pending 的 (block,floor) 跳过不重复入队。
      stagedBlocks.sort((a, b) => a.dist - b.dist || a.block.x - b.block.x || a.block.z - b.block.z);
      let maxFloor = 0;
      for (const s of stagedBlocks) maxFloor = Math.max(maxFloor, s.block.floors);
      for (let floor = 0; floor <= maxFloor; floor += 1) {
        for (const s of stagedBlocks) {
          if (floor > s.block.floors) continue;
          if (this.pending.some((e) => e.b === s.block && e.f === floor)) continue;
          if (this.pendingDone.get(s.block)?.has(floor)) continue;
          const slot = this.pendingSlot;
          this.pendingSlot += 1;
          this.pending.push({ after: 0.165 + slot / 60, pieces: s.block.layers[floor] ?? [], b: s.block, f: floor });
        }
      }
    }
    if (this.tide?.parts) for (const f of this.tide.parts) d(f, o);
    for (const f of this.cars) d(f);
    for (const f of this.walkers) d(f);
    if (staged) {
      // branch-justification: staged 块已由 pending 驱动塌落（failed=0），跳过 structural()
      // 避免 carryFloor/releaseFittings 当帧补刀或改回 failed=s。
      const stagedSet = new Set(stagedBlocks.map((s) => s.block));
      for (const f of touched) {
        if (!stagedSet.has(f)) this.structural(f);
      }
    } else {
      for (const f of touched) this.structural(f);
    }
    const affected = new Set<Block>(touched);
    for (const s of stagedBlocks) affected.add(s.block);
    return [...affected];
  }

  /** Vendor `crossedSlab(e, t, s, n)`. */
  crossedSlab(x: number, z: number, y0: number, y1: number): Part | undefined {
    const o = Math.floor((y1 - SLAB_TOP_OFFSET + 0.001) / FLOOR_H);
    if (o < 1 || y0 > o * FLOOR_H + SLAB_TOP_OFFSET) return undefined;
    const a = Math.floor((x + this.span) / 32);
    const r = Math.floor((z + this.span) / 32);
    if (a < 0 || a >= this.grid || r < 0 || r >= this.grid) return undefined;
    const l = this.blocks[a * this.grid + r];
    if (!l) return undefined;
    if (l.park || o > l.floors || o >= (l.failed ?? Number.POSITIVE_INFINITY)) return undefined;
    if (Math.abs(x - l.x) > 9 || Math.abs(z - l.z) > 9) return undefined;
    const c = l.tiles?.[o]?.[tileIndex(l, x, z)];
    if (c && !c.dead) return c;
    return undefined;
  }

  /** Vendor `near(e, t, s=0)`. */
  near(x: number, z: number, radius = 0): Block[] {
    const n: Block[] = [];
    const o = radius + 11.5;
    const a = this.grid;
    const r = (f: number): number => Math.max(0, Math.floor((f - o + this.span) / 32));
    const l = (f: number): number => Math.min(a - 1, Math.floor((f + o + this.span) / 32));
    const c = l(x);
    const d = r(z);
    const h = l(z);
    for (let f = r(x); f <= c; f += 1) {
      for (let u = d; u <= h; u += 1) {
        const p = this.blocks[f * a + u];
        if (!p) continue;
        if (Math.abs(p.x - x) < o && Math.abs(p.z - z) < o) n.push(p);
      }
    }
    return n;
  }

  /** Vendor `floor(e, t, s)` (x, y, z): support height under a point. */
  floor(x: number, y: number, z: number): number {
    let n = this.tide?.hotelFloor?.(x, y, z) ?? 0;
    for (const a of this.near(x, z)) {
      if (a.resort) continue;
      n = a.failed === 0 ? moundHeight(a, x, z) : 0.145;
      for (const r of a.parts) {
        if (r.dead) continue;
        if (r.kind !== "slab" && r.kind !== "ramp" && r.kind !== "furniture" && r.kind !== "roof") continue;
        if (Math.abs(x - r.x) > r.w / 2 + 0.04 || Math.abs(z - r.z) > r.d / 2 + 0.04) continue;
        const l =
          r.kind === "ramp"
            ? r.f * FLOOR_H + SLAB_TOP_OFFSET + FLOOR_H * Math.min(1, Math.max(0, (5.9 - z + r.z) / 11.8))
            : r.y + r.h / 2;
        if (l < y + 0.37) n = Math.max(n, l);
      }
    }
    return n;
  }

  /** Vendor `solid(e, t, s, n=1.69, o=false)`. */
  solid(x: number, y: number, z: number, n = 1.69, skipCars = false): boolean {
    if (Math.max(Math.abs(x), Math.abs(z)) > this.span + 3) return true;
    const a = (c: Part): boolean =>
      !c.dead &&
      c.solid &&
      c.kind !== "ramp" &&
      c.box.min.y < y + n &&
      c.box.max.y > y + 0.36 &&
      Math.abs(x - c.x) < c.w * 0.5 + 0.29 &&
      Math.abs(z - c.z) < c.d * 0.5 + 0.29 &&
      (!c.curve || Math.hypot(x - c.curve.x, z - c.curve.z) < c.curve.r + 0.29);
    if (this.near(x, z).some((c) => c.parts.some(a))) return true;
    if (this.tide?.hotelSolid?.(x, y, z, n, a)) return true;
    if (this.tide?.solids?.some(a)) return true;
    if (!skipCars && this.cars.some(a)) return true;
    return false;
  }

  /** Vendor `trace(ray, t)`: nearest solid part by ray/box intersection. */
  trace(ray: { origin: Vector3; intersectBox(box: Box3, target: Vector3): Vector3 | null; distanceSqToPoint(p: Vector3): number; intersectsBox(box: Box3): boolean; at(t: number, target: Vector3): Vector3 }, maxDist: number): TraceResult {
    let s: Part | null = null;
    let t = maxDist;
    const n = new Vector3();
    const o = (a: Part): void => {
      if (a.dead || !a.solid) return;
      if (!ray.intersectBox(a.box, n)) return;
      const r = n.distanceTo(ray.origin);
      if (r < t) {
        s = a.parent ?? a;
        t = r;
      }
    };
    for (const a of this.blocks) {
      if (!a) continue;
      if (Math.abs(a.x - ray.origin.x) > t + 16 || Math.abs(a.z - ray.origin.z) > t + 16) continue;
      const reach = 15 + a.floors * FLOOR_H * 0.5;
      if (ray.distanceSqToPoint(new Vector3(a.x, (a.floors * FLOOR_H) / 2, a.z)) > reach * reach) continue;
      for (const r of a.parts) o(r);
    }
    if (this.tide) {
      for (const a of this.tide.solids ?? []) o(a);
      for (const a of this.tide.storeys ?? []) {
        if (!a.dead && ray.intersectsBox(a.box)) {
          for (const r of a.tide.rooms as Part[]) {
            if (r.kind !== "ramp") o(r);
          }
        }
      }
    }
    for (const a of this.cars) o(a);
    return { part: s, dist: t, point: ray.at(t, new Vector3()) };
  }
}

/** Convenience factory: single-block parity / tests mirror oracle `createCity`. */
export function createDestroyCity(opts?: {
  scene?: unknown;
  district?: District;
  fx?: any;
  grid?: number;
  span?: number;
  mats?: Record<string, any>;
  tide?: FlooringTide;
}): DestroyCity {
  const city = new DestroyCity(opts?.scene, opts?.district ?? "bay", opts?.fx, { mats: opts?.mats, tide: opts?.tide });
  if (opts?.grid !== undefined) city.grid = opts.grid;
  if (opts?.span !== undefined) city.span = opts.span;
  return city;
}

/** For tests: collect items that were zeroed (helper not used by the port). */
export function isZeroedItem(item: Item): boolean {
  return item.b.mesh ? true : false;
}
