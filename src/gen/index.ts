/**
 * Unified gen facade (Phase 3b/3c): generation + destruction + rendering bridge.
 *
 * Consumers (the self-hosted demo now, the map demo in Phase 4) get one object:
 *   const city = createCity({ scene, district });
 *   city.buildSpecs(createDemoSpecs(district, seed));
 *   city.impact(...); city.tick(dt, camera.position); city.stamp(...);
 *   city.reset(); city.dispose();
 *
 * Low-level building blocks are re-exported for scripts/tests and the map seam (§B.4):
 * `buildBuilding`, `createBuildingContext`, `DestroyCity`, `FxRoot`, `Rubble`, `DamageEdges`,
 * `BatchRenderer`, `resolveBatchGeometry`, `geometryOf`, `createMaterials`, `createAssetTextures`.
 */
// branch-justification: ①district/kind/part 字面量只用于对齐 vendor map/block 契约（callDistrict、
//   park 跳过、stub block 字段）；②配置化会把 facade 与 oracle 判据拆成两套。
import { Group, Vector3 } from "three";
import type { Material } from "three";
import { buildBuilding, createBuildingContext } from "./building/building";
import { createRng, VENDOR_RNG_SEED } from "./rng";
import { DESTROY_CITY_GRID, DESTROY_CITY_SPAN, DestroyCity } from "./destroy/city";
import type { AttackInfo, PendingEntry } from "./destroy/city";
import { FxRoot } from "./destroy/stamp";
import { DamageEdges } from "./destroy/edges";
import { BatchRenderer } from "./render/batch";
import type { BatchRenderStats } from "./render/batch";
import { createCityMaterials, patchAllMaterials } from "./render/materials";
import { createAssetTextures } from "./render/loader";
import type { AssetTextures } from "./render/loader";
import { ensureDemoSigns } from "./demoSigns";
import { callDistrictOfSpec } from "./spec";
import type { DemoBlockSpec } from "./spec";
import type { ArenaParams, Batch, Block, District, Item, Part } from "./types";

export { buildBuilding, createBuildingContext } from "./building/building";
export { createRng, VENDOR_RNG_SEED } from "./rng";
export { DESTROY_CITY_GRID, DESTROY_CITY_SPAN, DestroyCity, moundHeight } from "./destroy/city";
export type { AttackInfo, PendingEntry, TraceResult } from "./destroy/city";
export { FxRoot, Rk, dk, uk, bk, Pavement, Fire, Impacts } from "./destroy/stamp";
export { DamageEdges, buildEdgeGeometry } from "./destroy/edges";
export { Rubble, RUBBLE_CAPACITIES, RUBBLE_LIVE_LIMIT, hm } from "./destroy/rubble";
export { BatchRenderer, RENDER_ORDER_BY_TYPE, DYNAMIC_MATRIX_TYPES } from "./render/batch";
export type { BatchRenderStats, BatchRenderOptions, BatchSyncOptions } from "./render/batch";
export {
  resolveBatchGeometry,
  geometryOf,
  resolveBatchMaterial,
  getBoxGeometry,
  OWNED_GF_TYPES,
  OWNED_R7_TYPES,
  ATLAS_TYPES,
  JP_ATLAS_FALLBACK_TYPES,
} from "./render/resolver";
export type { GeometryResolution } from "./render/resolver";
export {
  createMaterials,
  createCityMaterials,
  patchAllMaterials,
  patchMaterial,
  Ee,
} from "./render/materials";
export {
  createAssetTextures,
  MAP_TEXTURE_SPECS,
  NEON_TEXTURE_FILES,
  JP_ATLAS_TEXTURE_FILES,
  ASSET_TEXTURE_FILES,
  Db,
} from "./render/loader";
export type {
  AssetTextures,
  MapTextureSpec,
  NeonTextureKey,
  JpAtlasTextureKey,
} from "./render/loader";
export { createDemoSpecs, demoBlockSpecAt, callDistrictOfSpec, primarySpecOf } from "./spec";
export type { DemoBlockSpec } from "./spec";
export { tileIndex, FLOOR_H, SLAB_TOP_OFFSET, TILE_ADJACENCY } from "./layout";
export { C2, Xn, kb, W1, rn, Dp } from "./foot";
export type { SoleShape, ShoeShape, ShoeStateLike, ActorLike } from "./foot";
export type { ArenaParams, Batch, Block, District, Item, Part } from "./types";

const SILENT_AUDIO = {
  play(): void {},
  stop(): void {},
  set(): void {},
  stomp(): void {},
  clear(): void {},
};

export interface GenCityOptions {
  /** Parent object (usually THREE.Scene); the facade adds its own root group. */
  scene: { add(...objects: any[]): unknown };
  district?: District;
  seed?: number;
  grid?: number;
  span?: number;
  basePath?: string;
  rubbleUrl?: string;
  textures?: AssetTextures;
  mats?: Record<string, Material>;
  onCollapse?: (block: Block, floor: number) => void;
}

export interface GenFxStats {
  sprites: number;
  prints: number;
  transient: number;
  clusters: number;
  mounds: number;
  live: number;
  slumping: number;
}

export interface GenCityStats {
  district: District;
  blocks: number;
  parts: number;
  broken: number;
  pending: number;
  damage: number;
  score: number;
  batches: number;
  instances: number;
  packed: number;
  hidden: number;
  triangles: number;
  edges: number;
  edgeBatches: number;
  rubble: Record<string, number>;
  fx: GenFxStats;
  rubbleLoaded: boolean;
  rubbleError: string | null;
}

function stubBlock(col: number, row: number, span: number): Block {
  return {
    x: col * 32 - span + 16,
    z: row * 32 - span + 16,
    park: true,
    floors: 0,
    parts: [],
    failed: Number.POSITIVE_INFINITY,
    lost: 0,
    layers: [],
    shell: 0,
    tiles: [],
    facades: [],
    outer: false,
    lamps: [],
  };
}

export class GenCity {
  readonly district: District;
  readonly grid: number;
  readonly span: number;
  readonly seed: number;
  readonly root: Group;
  readonly textures: AssetTextures;
  readonly mats: Record<string, Material>;
  readonly city: DestroyCity;
  readonly fx: FxRoot;
  readonly renderer: BatchRenderer;
  readonly itemPart = new Map<Item, Part>();
  readonly rng: () => number;
  readonly ready: Promise<any>;
  private lastBroken = 0;
  private lastClusterCount = 0;
  private disposed = false;

  constructor(opts: GenCityOptions) {
    this.district = opts.district ?? "bay";
    this.grid = opts.grid ?? DESTROY_CITY_GRID;
    this.span = opts.span ?? DESTROY_CITY_SPAN;
    this.seed = opts.seed ?? 1;
    this.root = new Group();
    this.root.name = "gen-city";
    opts.scene.add(this.root);
    this.textures = opts.textures ?? createAssetTextures(opts.basePath ?? "./");
    this.mats = opts.mats ?? createCityMaterials(this.textures);
    if (opts.mats) patchAllMaterials(this.mats);
    this.rng = createRng(VENDOR_RNG_SEED);
    this.city = new DestroyCity(this.root, this.district, undefined, { mats: this.mats });
    this.city.grid = this.grid;
    this.city.span = this.span;
    this.city.traffic = { tick(): void {}, reset(): void {}, crush(): void {} };
    this.city.walkers = [];
    this.city.cars = [];
    this.fx = new FxRoot(this.root, SILENT_AUDIO, this.city, {
      rubbleOptions: { url: opts.rubbleUrl ?? "./rubble.glb" },
    });
    this.city.fx = this.fx;
    this.city.onCollapse = opts.onCollapse;
    this.ready = this.fx.ready;
    this.renderer = new BatchRenderer({ group: this.root, mats: this.mats });
    this.initGrid();
    this.city.reset();
  }

  private initGrid(): void {
    const blocks: Block[] = [];
    for (let col = 0; col < this.grid; col += 1) {
      for (let row = 0; row < this.grid; row += 1) {
        blocks[col * this.grid + row] = stubBlock(col, row, this.span);
      }
    }
    this.city.blocks = blocks;
  }

  /** Build one block from a map-derived spec and register it in the city grid. */
  addBlock(spec: DemoBlockSpec): Block {
    const block: Block = {
      x: spec.x,
      z: spec.z,
      outer: false,
      park: false,
      lamps: [],
      parts: [],
      layers: Array.from({ length: spec.floors + 1 }, () => [] as Part[]),
      floors: spec.floors,
      kind: spec.kindForBlock,
      retail: spec.retail,
      traditional: spec.traditional,
      style: spec.style,
      variant: spec.variant,
      design: spec.design,
      __worldStyle: spec.style,
      __worldVariant: spec.variant,
      __worldDesign: spec.design,
      channel: spec.channel,
      back: spec.back,
      brand: spec.brand,
      address: spec.address,
      failed: Number.POSITIVE_INFINITY,
      lost: 0,
    };
    const callDistrict = callDistrictOfSpec(spec);
    const ctx = createBuildingContext(callDistrict, this.rng, {
      span: this.span,
      parts: this.city.parts,
      batches: this.city.batches,
    });
    const params: ArenaParams = {
      partitions: spec.partitions,
      furniture: spec.furniture,
      style: spec.style,
      variant: spec.variant,
      design: spec.design,
    };
    const g = globalThis as { __ARENA_PARAMS__?: ArenaParams };
    const saved = g.__ARENA_PARAMS__;
    g.__ARENA_PARAMS__ = params;
    try {
      buildBuilding(ctx, block);
    } finally {
      if (saved === undefined) delete g.__ARENA_PARAMS__;
      else g.__ARENA_PARAMS__ = saved;
    }
    ensureDemoSigns(ctx, block, block.style ?? spec.style);
    for (const part of block.parts) {
      for (const item of part.items) this.itemPart.set(item, part);
    }
    const col = Math.floor((spec.x + this.span) / 32);
    const row = Math.floor((spec.z + this.span) / 32);
    if (col >= 0 && col < this.grid && row >= 0 && row < this.grid) {
      this.city.blocks[col * this.grid + row] = block;
    }
    this.city.total += block.shell ?? 0;
    return block;
  }

  buildSpecs(specs: readonly DemoBlockSpec[]): Block[] {
    const blocks = specs.map((spec) => this.addBlock(spec));
    this.syncBatches(true);
    return blocks;
  }

  syncBatches(force = false): BatchRenderStats {
    const clusterParts = new Set<Part>();
    for (const cluster of this.fx.rubble.clusters ?? []) {
      if (cluster && cluster.part) clusterParts.add(cluster.part);
    }
    const stats = this.renderer.sync(this.city, {
      itemPart: this.itemPart,
      clusterParts,
      force,
    });
    this.lastBroken = this.city.broken.length;
    this.lastClusterCount = this.fx.rubble.clusters?.length ?? 0;
    return stats;
  }

  impact(
    point: { x: number; y: number; z: number },
    radius: number,
    height?: number,
    info?: AttackInfo,
  ): Block[] {
    const hit = this.city.impact(new Vector3(point.x, point.y, point.z), radius, height, info);
    this.syncBatches();
    return hit;
  }

  stamp(
    point: { x: number; y: number; z: number },
    yaw: number,
    size: number,
    depth: number,
    power: number,
    opts: { quiet?: boolean; kind?: string; shoe?: any } = {},
  ): void {
    this.fx.stamp(
      new Vector3(point.x, point.y, point.z),
      yaw,
      size,
      depth,
      power,
      opts.quiet ?? false,
      opts.kind ?? "stomp",
      opts.shoe ?? null,
    );
  }

  /** Force-collapse one block through the normal pending queue (0.165 + k*0.153 per floor). */
  collapse(block: Block): void {
    const aliveFloors: number[] = [];
    for (let f = 0; f <= block.floors; f += 1) {
      if ((block.layers[f] ?? []).some((p) => !p.dead)) aliveFloors.push(f);
    }
    this.city.pending.length = 0;
    if (aliveFloors.length === 0) {
      // 全死块清 pending / 置 failed=0 会改变 collectDeadItems 的 held 判定 → 失效死集缓存
      this.city.markDeadBlockDirty?.(block);
      this.city.__k7DeadVer = (this.city.__k7DeadVer + 1) >>> 0;
      block.failed = 0;
      return;
    }
    aliveFloors.forEach((f, k) => {
      this.city.pending.push({
        after: 0.165 + k * 0.153,
        pieces: block.layers[f] ?? [],
        b: block,
        f,
      });
    });
    block.failed = 0;
  }

  tick(dt: number, cameraPos: { x: number; y?: number; z: number }): void {
    if (dt > 0) {
      let remaining = Math.min(dt, 0.5);
      const step = 1 / 60;
      let guard = 0;
      while (remaining > 1e-9 && guard < 400) {
        const sub = Math.min(step, remaining);
        this.city.tick(sub, { x: cameraPos.x, z: cameraPos.z });
        this.fx.tick(sub);
        remaining -= sub;
        guard += 1;
      }
    }
    const clusterCount = this.fx.rubble.clusters?.length ?? 0;
    if (
      this.city.broken.length !== this.lastBroken ||
      clusterCount !== this.lastClusterCount
    ) {
      this.syncBatches();
    }
    const cam = { x: cameraPos.x, y: cameraPos.y ?? 0, z: cameraPos.z };
    this.city.edges.draw(cam, cam);
    this.fx.rubble.draw();
  }

  reset(): void {
    this.fx.clear();
    this.city.reset();
    this.syncBatches(true);
  }

  stats(): GenCityStats {
    const rs = this.fx.rubble.stats();
    const es = this.city.edges.stats();
    const bs = this.renderer.stats();
    return {
      district: this.district,
      blocks: this.city.blocks.filter((b) => b && !b.park).length,
      parts: this.city.parts.length,
      broken: this.city.broken.length,
      pending: this.city.pending.length,
      damage: this.city.damage,
      score: this.city.score,
      batches: bs.meshes,
      instances: bs.instances,
      packed: bs.packed,
      hidden: bs.hidden,
      triangles: bs.triangles,
      edges: es.edges,
      edgeBatches: es.batches,
      rubble: rs,
      fx: {
        sprites: this.fx.sprites.length,
        prints: this.fx.prints.length,
        transient: this.fx.transient.length,
        clusters: this.fx.rubble.clusters?.length ?? 0,
        mounds: this.fx.rubble.mounds.size,
        live: this.fx.rubble.live.length,
        slumping: this.fx.rubble.slumping.size,
      },
      rubbleLoaded:
        this.fx.rubble.loadError === null && Object.keys(this.fx.rubble.moving).length > 0,
      rubbleError: this.fx.rubble.loadError,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.fx.clear();
    this.renderer.dispose();
    this.root.removeFromParent();
    for (const material of Object.values(this.mats)) material?.dispose?.();
    this.textures.ash?.dispose?.();
    for (const texture of Object.values(this.textures.neon ?? {})) texture?.dispose?.();
    for (const texture of Object.values(this.textures.jp ?? {})) texture?.dispose?.();
  }

  // ---- §B.4 city-shape delegates (future map demo seam) ----
  get parts(): Part[] {
    return this.city.parts;
  }
  get blocks(): Block[] {
    return this.city.blocks;
  }
  get batches(): Record<string, Batch> {
    return this.city.batches as Record<string, Batch>;
  }
  get edges(): DamageEdges {
    return this.city.edges;
  }
  get pending(): PendingEntry[] {
    return this.city.pending;
  }
  get dirty(): Set<any> {
    return this.city.dirty;
  }
  floor(x: number, y: number, z: number): number {
    return this.city.floor(x, y, z);
  }
  solid(x: number, y: number, z: number, n?: number, skipCars?: boolean): boolean {
    return this.city.solid(x, y, z, n, skipCars);
  }
  trace(ray: Parameters<DestroyCity["trace"]>[0], maxDist: number) {
    return this.city.trace(ray, maxDist);
  }
  near(x: number, z: number, radius?: number): Block[] {
    return this.city.near(x, z, radius);
  }
  crossedSlab(x: number, z: number, y0: number, y1: number): Part | undefined {
    return this.city.crossedSlab(x, z, y0, y1);
  }
  structural(block: Block): void {
    this.city.structural(block);
    this.syncBatches();
  }
  breakPart(part: Part, fell = false): void {
    this.city.breakPart(part, fell);
    this.syncBatches();
  }
  break(part: Part, fell = false): void {
    this.city.break(part, fell);
    this.syncBatches();
  }
  building(spec: DemoBlockSpec): Block {
    return this.addBlock(spec);
  }
}

export function createCity(opts: GenCityOptions): GenCity {
  return new GenCity(opts);
}

export function buildBlock(city: GenCity, spec: DemoBlockSpec): Block {
  return city.addBlock(spec);
}

export function createFx(
  scene: any,
  city: DestroyCity,
  audio?: any,
  opts?: { rubbleOptions?: any },
): FxRoot {
  return new FxRoot(scene, audio ?? SILENT_AUDIO, city, opts);
}
