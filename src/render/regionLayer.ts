/** L4 区域地块层：保留全画（256 region cells + 16 provinces + 边框），固定最坏容量一次写满；无分档/视锥/相机依赖。 */
import * as THREE from "three";
import type { DemoLevel } from "../core/levels";
import {
  PROVINCES_SIDE,
  PROVINCE_SIZE,
  REGION_CELL,
  REGION_CELLS_SIDE,
  WORLD_HALF,
  fullRegionMap,
  type RegionKind,
} from "../core/regionGenLayer";
import {
  PROVINCE_BORDER_COLOR,
  REGION_BOUNDARY_COLOR,
  REGION_KINDS,
  REGION_PALETTE,
} from "../core/regionPalette";

export const AGG_CELL = REGION_CELL * 2;
export const FAR_CELL = PROVINCE_SIZE;
const AGG_SIDE = REGION_CELLS_SIDE / 2;

/** 固定最坏容量（独立常量，与规格解耦）：全 16×16 cells 同 kind 也不越界。 */
export const REGION_BASE_CAP = 256;
export const REGION_FRAME_CAP = 1024;
export const REGION_FAR_CAP = 16;
export const REGION_BOUNDARY_FLOATS = 256 * 8 * 3;
export const REGION_PROVINCE_FLOATS = 16 * 8 * 3;

const BASE_Y = 0.015;
const FRAME_Y = 0.02;
const BOUNDARY_Y = 0.03;
const PROVINCE_Y = 0.05;
const FAR_Y = 0.01;

interface Rect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

interface TileData {
  key: string;
  kind: RegionKind;
  rect: Rect;
}

export interface RegionLayerStats {
  rendered: number;
  cells: number;
  provinces: number;
  aggregateTiles: number;
  farBlocks: number;
  kinds: Record<RegionKind, number>;
  provinceKinds: Record<RegionKind, number>;
  rebuilds: number;
  lastUpdateMs: number;
}

function emptyKindCounts(): Record<RegionKind, number> {
  return { city: 0, town: 0, nature: 0 };
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function cellRectOf(col: number, row: number): Rect {
  const minX = col * REGION_CELL - WORLD_HALF;
  const minZ = row * REGION_CELL - WORLD_HALF;
  return { minX, minZ, maxX: minX + REGION_CELL, maxZ: minZ + REGION_CELL };
}

function tileRectOf(index: number, size: number): Rect {
  const minX = index * size - WORLD_HALF;
  return { minX, minZ: minX, maxX: minX + size, maxZ: minX + size };
}

function dominantKind(kinds: readonly RegionKind[]): RegionKind {
  let best: RegionKind = "city";
  let bestCount = -1;
  for (const k of REGION_KINDS) {
    let n = 0;
    for (const x of kinds) if (x === k) n += 1;
    if (n > bestCount) {
      bestCount = n;
      best = k;
    }
  }
  return best;
}

export class RegionLayer {
  readonly group = new THREE.Group();
  private readonly scene: THREE.Scene;
  private seed: number;
  private level: DemoLevel;
  private rebuilds = 0;
  private sites: Array<{ cellCol: number; cellRow: number; kind: RegionKind }> = [];
  private readonly aggregateTiles = new Map<string, TileData>();
  private readonly provinceTiles = new Map<string, TileData>();
  private readonly matrix = new THREE.Matrix4();
  private readonly geometry = new THREE.PlaneGeometry(1, 1);
  private readonly meshes: {
    base: Record<RegionKind, THREE.InstancedMesh>;
    frame: Record<RegionKind, THREE.InstancedMesh>;
    far: Record<RegionKind, THREE.InstancedMesh>;
  };
  private readonly boundaryGeometry = new THREE.BufferGeometry();
  private readonly provinceGeometry = new THREE.BufferGeometry();
  private readonly boundaryAttr: THREE.BufferAttribute;
  private readonly provinceAttr: THREE.BufferAttribute;
  private readonly boundaryLines: THREE.LineSegments;
  private readonly provinceLines: THREE.LineSegments;
  private lastStats: RegionLayerStats;

  constructor(scene: THREE.Scene, seed: number, level: DemoLevel = 4) {
    this.scene = scene;
    this.seed = seed;
    this.level = level;
    this.group.name = "region-layer";
    this.geometry.rotateX(-Math.PI / 2);
    const mk = (name: string, color: number, capacity: number): THREE.InstancedMesh => {
      const mat = new THREE.MeshBasicMaterial({ color });
      const mesh = new THREE.InstancedMesh(this.geometry, mat, capacity);
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
      return mesh;
    };
    const base = {} as Record<RegionKind, THREE.InstancedMesh>;
    const frame = {} as Record<RegionKind, THREE.InstancedMesh>;
    const far = {} as Record<RegionKind, THREE.InstancedMesh>;
    for (const k of REGION_KINDS) {
      const c = REGION_PALETTE[k];
      base[k] = mk(`region-t0-${k}`, c.base, REGION_BASE_CAP);
      frame[k] = mk(`region-frame-${k}`, c.frame, REGION_FRAME_CAP);
      far[k] = mk(`region-far-${k}`, c.far, REGION_FAR_CAP);
    }
    this.meshes = { base, frame, far };
    this.boundaryAttr = new THREE.BufferAttribute(new Float32Array(REGION_BOUNDARY_FLOATS), 3);
    this.boundaryAttr.setUsage(THREE.DynamicDrawUsage);
    this.boundaryGeometry.setAttribute("position", this.boundaryAttr);
    this.boundaryGeometry.setDrawRange(0, 0);
    this.boundaryLines = new THREE.LineSegments(
      this.boundaryGeometry,
      new THREE.LineBasicMaterial({ color: REGION_BOUNDARY_COLOR, depthWrite: false }),
    );
    this.boundaryLines.name = "region-boundary";
    this.boundaryLines.frustumCulled = false;
    this.group.add(this.boundaryLines);
    this.provinceAttr = new THREE.BufferAttribute(new Float32Array(REGION_PROVINCE_FLOATS), 3);
    this.provinceAttr.setUsage(THREE.DynamicDrawUsage);
    this.provinceGeometry.setAttribute("position", this.provinceAttr);
    this.provinceGeometry.setDrawRange(0, 0);
    this.provinceLines = new THREE.LineSegments(
      this.provinceGeometry,
      new THREE.LineBasicMaterial({ color: PROVINCE_BORDER_COLOR, depthWrite: false }),
    );
    this.provinceLines.name = "region-province-border";
    this.provinceLines.frustumCulled = false;
    this.group.add(this.provinceLines);
    scene.add(this.group);
    this.lastStats = {
      rendered: 0,
      cells: 0,
      provinces: 0,
      aggregateTiles: 0,
      farBlocks: 0,
      kinds: emptyKindCounts(),
      provinceKinds: emptyKindCounts(),
      rebuilds: 0,
      lastUpdateMs: 0,
    };
    this.rebuildData();
    this.rebuilds = 1;
  }

  private writeQuad(mesh: THREE.InstancedMesh, index: number, rect: Rect, y: number): void {
    const w = Math.max(0, rect.maxX - rect.minX);
    const h = Math.max(0, rect.maxZ - rect.minZ);
    this.matrix.makeScale(w, 1, h);
    this.matrix.setPosition((rect.minX + rect.maxX) / 2, y, (rect.minZ + rect.maxZ) / 2);
    mesh.setMatrixAt(index, this.matrix);
  }

  private writeFrame(mesh: THREE.InstancedMesh, start: number, rect: Rect): number {
    const w = Math.max(0, rect.maxX - rect.minX);
    const h = Math.max(0, rect.maxZ - rect.minZ);
    const t = Math.max(4, Math.min(48, Math.min(w, h) * 0.05));
    const strips: Rect[] = [
      { minX: rect.minX, minZ: rect.minZ, maxX: rect.maxX, maxZ: rect.minZ + t },
      { minX: rect.minX, minZ: rect.maxZ - t, maxX: rect.maxX, maxZ: rect.maxZ },
      { minX: rect.minX, minZ: rect.minZ + t, maxX: rect.minX + t, maxZ: rect.maxZ - t },
      { minX: rect.maxX - t, minZ: rect.minZ + t, maxX: rect.maxX, maxZ: rect.maxZ - t },
    ];
    for (let i = 0; i < strips.length; i += 1) this.writeQuad(mesh, start + i, strips[i], FRAME_Y);
    return start + strips.length;
  }

  private pushRectEdges(attr: THREE.BufferAttribute, vertex: number, rect: Rect, y: number): number {
    const arr = attr.array as Float32Array;
    const seg = [
      rect.minX, y, rect.minZ, rect.maxX, y, rect.minZ,
      rect.maxX, y, rect.minZ, rect.maxX, y, rect.maxZ,
      rect.maxX, y, rect.maxZ, rect.minX, y, rect.maxZ,
      rect.minX, y, rect.maxZ, rect.minX, y, rect.minZ,
    ];
    arr.set(seg, vertex * 3);
    return vertex + 8;
  }

  private rebuildData(): void {
    const tStart = nowMs();
    this.aggregateTiles.clear();
    this.provinceTiles.clear();
    this.sites = fullRegionMap(this.seed).sites;
    for (let ay = 0; ay < AGG_SIDE; ay += 1) {
      for (let ax = 0; ax < AGG_SIDE; ax += 1) {
        const kinds: RegionKind[] = [];
        for (let dr = 0; dr < 2; dr += 1) {
          for (let dc = 0; dc < 2; dc += 1) {
            const c = ax * 2 + dc;
            const r = ay * 2 + dr;
            if (c < REGION_CELLS_SIDE && r < REGION_CELLS_SIDE) {
              kinds.push(this.sites[r * REGION_CELLS_SIDE + c].kind);
            }
          }
        }
        const key = `${this.seed}|L4|agg:${ax},${ay}`;
        this.aggregateTiles.set(key, { key, kind: dominantKind(kinds), rect: tileRectOf(ax, AGG_CELL) });
      }
    }
    for (let py = 0; py < PROVINCES_SIDE; py += 1) {
      for (let px = 0; px < PROVINCES_SIDE; px += 1) {
        const kinds: RegionKind[] = [];
        for (let dr = 0; dr < PROVINCES_SIDE; dr += 1) {
          for (let dc = 0; dc < PROVINCES_SIDE; dc += 1) {
            const c = px * PROVINCES_SIDE + dc;
            const r = py * PROVINCES_SIDE + dr;
            kinds.push(this.sites[r * REGION_CELLS_SIDE + c].kind);
          }
        }
        const key = `${this.seed}|L4|prov:${px},${py}`;
        this.provinceTiles.set(key, { key, kind: dominantKind(kinds), rect: tileRectOf(px, FAR_CELL) });
      }
    }
    const baseCounts = emptyKindCounts();
    const frameCounts = emptyKindCounts();
    const farCounts = emptyKindCounts();
    const kinds = emptyKindCounts();
    const provinceKinds = emptyKindCounts();
    let boundaryVertex = 0;
    let provinceVertex = 0;
    for (const site of this.sites) {
      const rect = cellRectOf(site.cellCol, site.cellRow);
      const kind = site.kind;
      const bi = baseCounts[kind];
      this.writeQuad(this.meshes.base[kind], bi, rect, BASE_Y);
      baseCounts[kind] = bi + 1;
      const fi = frameCounts[kind];
      frameCounts[kind] = this.writeFrame(this.meshes.frame[kind], fi, rect);
      boundaryVertex = this.pushRectEdges(this.boundaryAttr, boundaryVertex, rect, BOUNDARY_Y);
      kinds[kind] += 1;
    }
    for (const tile of this.provinceTiles.values()) {
      const kind = tile.kind;
      const ri = farCounts[kind];
      this.writeQuad(this.meshes.far[kind], ri, tile.rect, FAR_Y);
      farCounts[kind] = ri + 1;
      provinceVertex = this.pushRectEdges(this.provinceAttr, provinceVertex, tile.rect, PROVINCE_Y);
      provinceKinds[kind] += 1;
    }
    let rendered = 0;
    for (const k of REGION_KINDS) {
      this.meshes.base[k].count = baseCounts[k];
      this.meshes.frame[k].count = frameCounts[k];
      this.meshes.far[k].count = farCounts[k];
      this.meshes.base[k].instanceMatrix.needsUpdate = true;
      this.meshes.frame[k].instanceMatrix.needsUpdate = true;
      this.meshes.far[k].instanceMatrix.needsUpdate = true;
      rendered += baseCounts[k] + farCounts[k];
    }
    this.boundaryAttr.needsUpdate = true;
    this.boundaryGeometry.setDrawRange(0, boundaryVertex);
    this.provinceAttr.needsUpdate = true;
    this.provinceGeometry.setDrawRange(0, provinceVertex);
    this.lastStats = {
      rendered,
      cells: this.sites.length,
      provinces: this.provinceTiles.size,
      aggregateTiles: this.aggregateTiles.size,
      farBlocks: this.provinceTiles.size,
      kinds,
      provinceKinds,
      rebuilds: this.rebuilds,
      lastUpdateMs: Math.round((nowMs() - tStart) * 100) / 100,
    };
  }

  cacheKeys(): string[] {
    return [...this.aggregateTiles.keys(), ...this.provinceTiles.keys()];
  }

  /** 无相机参数：数据已在 rebuildData 一次写满，仅返回统计。 */
  update(): RegionLayerStats {
    return this.stats();
  }

  stats(): RegionLayerStats {
    const s = this.lastStats;
    return {
      ...s,
      kinds: { ...s.kinds },
      provinceKinds: { ...s.provinceKinds },
      rebuilds: this.rebuilds,
    };
  }

  reset(seed: number = this.seed, level: DemoLevel = this.level): void {
    this.seed = seed;
    this.level = level;
    this.rebuilds += 1;
    this.rebuildData();
    this.lastStats = { ...this.lastStats, rebuilds: this.rebuilds };
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const group of [this.meshes.base, this.meshes.frame, this.meshes.far]) {
      for (const k of REGION_KINDS) {
        const mesh = group[k];
        mesh.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    }
    this.geometry.dispose();
    this.boundaryGeometry.dispose();
    this.provinceGeometry.dispose();
    (this.boundaryLines.material as THREE.Material).dispose();
    (this.provinceLines.material as THREE.Material).dispose();
  }
}
