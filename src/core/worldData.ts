/** arch v2 A 世界数据层：building-only 单源 + 分块 LRU/pin + 世界空间查询（engine-free）。 */
import { LAYOUT_SEED } from "./layoutConstants.ts";
import { buildingGridSpecAt, type BuildingGridSpec } from "./gridCity.ts";
import { styleForWorld, wholeBuildingAssetPath, type District } from "./style.ts";
import { insideFootprint, regionAt, type RegionKind } from "./regionGenLayer.ts";
import {
  PROC_TILE,
  WORLD_CELL,
  WORLD_CELLS_PER_SIDE,
  WORLD_HALF,
  type WorldRect,
  worldColOfX,
  worldRowOfZ,
  worldXOfCol,
  worldZOfRow,
} from "./worldCoords.ts";

export const DATA_HIERARCHY = {
  cell: 32,
  block: 256,
  procTile: 1024,
  city: 2048,
  region: 6144,
  province: 24576,
} as const;

export const WORLD_DATA_LIMITS = {
  blockLru: 512,
  buildingRecordLru: 8192,
  pinnedMaxBlocks: 4096,
} as const;

export type EntityType = "building";

export interface WholeBuildingProjection {
  buildingId: string;
  assetPath: string;
  styleFamily: District;
  scale: 1;
}

export interface WorldBuildingRecord {
  key: string;
  worldCol: number;
  worldRow: number;
  x: number;
  z: number;
  lot: "building";
  modelId: string;
  big: boolean;
  district: District;
  kind: string;
  floors: number;
  style: number;
  variant: number;
  design: number;
  designHigh: boolean;
  partitions: number;
  furniture: number;
  retail: boolean;
  traditional: boolean;
  yaw: number;
  whole: WholeBuildingProjection;
  regionId: string;
  regionKind: RegionKind;
  inCityTownFootprint: boolean;
}

export interface WorldEntity {
  key: string;
  type: EntityType;
  worldCol: number;
  worldRow: number;
  slot: number;
  x: number;
  z: number;
  lot: "building";
  buildingId?: string;
  big?: boolean;
  building?: WorldBuildingRecord;
  regionId?: string;
}

export interface BlockChunk {
  bx: number;
  bz: number;
  key: string;
  buildings: WorldBuildingRecord[];
  byCell: Array<readonly string[]>;
  summary: { buildings: number };
}

export interface WorldData {
  readonly seed: number;
  readonly version: number;
}

export interface ParsedEntityKey {
  type: EntityType;
  worldCol: number;
  worldRow: number;
  slot: number;
}

export interface WorldDataStats {
  blockBuilds: number;
  blockHits: number;
  recordHits: number;
  recordMisses: number;
  evictions: number;
  pinnedBlocks: number;
  cacheSizes: {
    blocks: number;
    records: number;
  };
  memoryEstimateBytes: number;
}

export interface WorldCellLook {
  valid: boolean;
  x: number;
  z: number;
  district: District;
  kind: string;
  floors: number;
  style: number;
  variant: number;
  design: number;
  designHigh: boolean;
  partitions: number;
  furniture: number;
  retail: boolean;
  traditional: boolean;
  park: boolean;
  lot: "building" | "park";
  buildingId?: string;
  big?: boolean;
}

interface InternalBlock extends BlockChunk {
  buildingEntities: WorldEntity[];
}

interface WorldDataStore extends WorldData {
  blocks: Map<string, InternalBlock>;
  records: Map<string, WorldBuildingRecord>;
  pins: Map<string, number>;
  counters: {
    blockBuilds: number;
    blockHits: number;
    recordHits: number;
    recordMisses: number;
    evictions: number;
  };
}

const stores = new Map<number, WorldDataStore>();
let worldVersion = 1;

export function getWorldData(seed: number = LAYOUT_SEED): WorldData {
  let store = stores.get(seed);
  if (!store) {
    store = {
      seed,
      version: worldVersion,
      blocks: new Map<string, InternalBlock>(),
      records: new Map<string, WorldBuildingRecord>(),
      pins: new Map<string, number>(),
      counters: {
        blockBuilds: 0,
        blockHits: 0,
        recordHits: 0,
        recordMisses: 0,
        evictions: 0,
      },
    };
    stores.set(seed, store);
  }
  return store;
}

export function resetWorldData(): void {
  stores.clear();
  worldVersion += 1;
}

function asStore(data: WorldData): WorldDataStore {
  return data as WorldDataStore;
}

const TILE_CELLS_SIDE = PROC_TILE / WORLD_CELL;
const BLOCK_CELLS_SIDE = DATA_HIERARCHY.block / WORLD_CELL;
const BLOCK_COLS = WORLD_CELLS_PER_SIDE / BLOCK_CELLS_SIDE;

export function worldColOfCell(tileCol: number, localCol: number): number {
  return tileCol * TILE_CELLS_SIDE + localCol;
}

export function worldRowOfCell(tileRow: number, localRow: number): number {
  return tileRow * TILE_CELLS_SIDE + localRow;
}

export {
  worldColOfX,
  worldRowOfZ,
  worldXOfCol,
  worldZOfRow,
};

export function entityKey(_type: EntityType, worldCol: number, worldRow: number, _slot = 0): string {
  return `b:${worldCol},${worldRow}`;
}

export function parseEntityKey(key: string): ParsedEntityKey | null {
  const m = /^b:(-?\d+),(-?\d+)$/.exec(key);
  if (!m) return null;
  const worldCol = Number(m[1]);
  const worldRow = Number(m[2]);
  if (!Number.isFinite(worldCol) || !Number.isFinite(worldRow)) return null;
  return { type: "building", worldCol, worldRow, slot: 0 };
}

function blockOfCell(worldCol: number, worldRow: number): { bx: number; bz: number } | null {
  if (worldCol < 0 || worldRow < 0 || worldCol >= WORLD_CELLS_PER_SIDE || worldRow >= WORLD_CELLS_PER_SIDE) return null;
  return { bx: Math.floor(worldCol / BLOCK_CELLS_SIDE), bz: Math.floor(worldRow / BLOCK_CELLS_SIDE) };
}

function blockKeyOf(bx: number, bz: number): string {
  return `blk:${bx},${bz}`;
}

function emptyLook(seed: number, worldCol: number, worldRow: number, valid: boolean): WorldCellLook {
  const x = valid ? worldXOfCol(worldCol) : 0;
  const z = valid ? worldZOfRow(worldRow) : 0;
  return {
    valid,
    x,
    z,
    district: valid ? styleForWorld(seed, x, z) : "bay",
    kind: "",
    floors: 0,
    style: 0,
    variant: 0,
    design: 0,
    designHigh: false,
    partitions: 0,
    furniture: 0,
    retail: false,
    traditional: false,
    park: true,
    lot: "park",
    big: false,
  };
}

export function cellLookAt(data: WorldData, worldCol: number, worldRow: number): WorldCellLook {
  const store = asStore(data);
  const valid = worldCol >= 0 && worldRow >= 0 && worldCol < WORLD_CELLS_PER_SIDE && worldRow < WORLD_CELLS_PER_SIDE;
  if (!valid) return emptyLook(store.seed, worldCol, worldRow, false);
  const spec = buildingGridSpecAt(store.seed, worldCol, worldRow);
  if (!spec) return emptyLook(store.seed, worldCol, worldRow, true);
  return {
    valid: true,
    x: spec.x,
    z: spec.z,
    district: spec.district,
    kind: spec.kind,
    floors: spec.floors,
    style: spec.style,
    variant: spec.variant,
    design: spec.design,
    designHigh: spec.designHigh,
    partitions: spec.partitions,
    furniture: spec.furniture,
    retail: spec.retail,
    traditional: spec.traditional,
    park: false,
    lot: "building",
    buildingId: spec.modelId,
    big: false,
  };
}

function makeBuildingRecord(store: WorldDataStore, spec: BuildingGridSpec): WorldBuildingRecord {
  const key = spec.key;
  const existing = store.records.get(key);
  if (existing) {
    store.counters.recordHits += 1;
    store.records.delete(key);
    store.records.set(key, existing);
    return existing;
  }
  store.counters.recordMisses += 1;
  const record: WorldBuildingRecord = {
    key,
    worldCol: spec.worldCol,
    worldRow: spec.worldRow,
    x: spec.x,
    z: spec.z,
    lot: "building",
    modelId: spec.modelId,
    big: false,
    district: spec.district,
    kind: spec.kind,
    floors: spec.floors,
    style: spec.style,
    variant: spec.variant,
    design: spec.design,
    designHigh: spec.designHigh,
    partitions: spec.partitions,
    furniture: spec.furniture,
    retail: spec.retail,
    traditional: spec.traditional,
    yaw: spec.yaw,
    whole: {
      buildingId: spec.modelId,
      assetPath: wholeBuildingAssetPath(spec.modelId), // 仅数据残留（资产已下线、无请求）
      styleFamily: spec.district,
      scale: 1,
    },
    regionId: spec.regionId,
    regionKind: spec.regionKind,
    inCityTownFootprint: spec.inCityTownFootprint,
  };
  store.records.set(key, record);
  while (store.records.size > WORLD_DATA_LIMITS.buildingRecordLru) {
    const first = store.records.keys().next().value;
    if (first === undefined) break;
    store.records.delete(first);
  }
  return record;
}

function buildingEntityOf(record: WorldBuildingRecord): WorldEntity {
  return {
    key: record.key,
    type: "building",
    worldCol: record.worldCol,
    worldRow: record.worldRow,
    slot: 0,
    x: record.x,
    z: record.z,
    lot: "building",
    buildingId: record.modelId,
    big: record.big,
    building: record,
    regionId: record.regionId,
  };
}

function createBlock(store: WorldDataStore, bx: number, bz: number): InternalBlock {
  const worldCol0 = bx * BLOCK_CELLS_SIDE;
  const worldRow0 = bz * BLOCK_CELLS_SIDE;
  const buildings: WorldBuildingRecord[] = [];
  const buildingEntities: WorldEntity[] = [];
  const byCell: Array<readonly string[]> = new Array(BLOCK_CELLS_SIDE * BLOCK_CELLS_SIDE);
  for (let i = 0; i < byCell.length; i += 1) byCell[i] = [];
  for (let lr = 0; lr < BLOCK_CELLS_SIDE; lr += 1) {
    for (let lc = 0; lc < BLOCK_CELLS_SIDE; lc += 1) {
      const worldCol = worldCol0 + lc;
      const worldRow = worldRow0 + lr;
      const spec = buildingGridSpecAt(store.seed, worldCol, worldRow);
      if (!spec) continue;
      const record = makeBuildingRecord(store, spec);
      const entity = buildingEntityOf(record);
      buildings.push(record);
      buildingEntities.push(entity);
      byCell[lc * BLOCK_CELLS_SIDE + lr] = [record.key];
    }
  }
  const byKey = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  buildings.sort(byKey);
  buildingEntities.sort(byKey);
  return {
    bx,
    bz,
    key: blockKeyOf(bx, bz),
    buildings,
    byCell,
    summary: { buildings: buildings.length },
    buildingEntities,
  };
}

function storeBlock(store: WorldDataStore, block: InternalBlock): void {
  if (store.blocks.size >= WORLD_DATA_LIMITS.blockLru) {
    for (const key of store.blocks.keys()) {
      if (store.pins.has(key)) continue;
      store.blocks.delete(key);
      store.counters.evictions += 1;
      break;
    }
    if (store.blocks.size >= WORLD_DATA_LIMITS.blockLru) {
      const first = store.blocks.keys().next().value;
      if (first !== undefined) {
        store.blocks.delete(first);
        store.counters.evictions += 1;
      }
    }
  }
  store.blocks.set(block.key, block);
}

function getBlock(store: WorldDataStore, bx: number, bz: number): InternalBlock | null {
  if (bx < 0 || bz < 0 || bx >= BLOCK_COLS || bz >= BLOCK_COLS) return null;
  const key = blockKeyOf(bx, bz);
  const cached = store.blocks.get(key);
  if (cached) {
    store.counters.blockHits += 1;
    store.blocks.delete(key);
    store.blocks.set(key, cached);
    return cached;
  }
  store.counters.blockBuilds += 1;
  const block = createBlock(store, bx, bz);
  storeBlock(store, block);
  return block;
}

export function buildingAt(data: WorldData, key: string): WorldBuildingRecord | null {
  const store = asStore(data);
  const parsed = parseEntityKey(key);
  // branch-justification: ①EntityType 只剩 building（arch v2 A 收窄）；②按 key 类型校验属数据语义本身
  if (!parsed || parsed.type !== "building") return null;
  const cached = store.records.get(key);
  if (cached) {
    store.counters.recordHits += 1;
    store.records.delete(key);
    store.records.set(key, cached);
    return cached;
  }
  const b = blockOfCell(parsed.worldCol, parsed.worldRow);
  if (!b) return null;
  const block = getBlock(store, b.bx, b.bz);
  if (!block) return null;
  const record = block.buildings.find((r) => r.key === key);
  if (!record) return null;
  store.counters.recordMisses += 1;
  store.records.set(key, record);
  while (store.records.size > WORLD_DATA_LIMITS.buildingRecordLru) {
    const first = store.records.keys().next().value;
    if (first === undefined) break;
    store.records.delete(first);
  }
  return record;
}

export function entityAt(data: WorldData, key: string): WorldEntity | null {
  const store = asStore(data);
  const parsed = parseEntityKey(key);
  if (!parsed) return null;
  const b = blockOfCell(parsed.worldCol, parsed.worldRow);
  if (!b) return null;
  const block = getBlock(store, b.bx, b.bz);
  if (!block) return null;
  // branch-justification: ①EntityType 只剩 building（arch v2 A 收窄）；②按 key 类型分派属数据语义本身
  if (parsed.type === "building") {
    if (parsed.slot !== 0) return null;
    const rec = buildingAt(data, key);
    if (!rec) return null;
    return buildingEntityOf(rec);
  }
  return null;
}

export function forEachBlockInRect(
  rect: WorldRect,
  blockMeters: number,
  visit: (col: number, row: number, rect: WorldRect) => void | boolean,
): void {
  const blocksPerSide = Math.floor((WORLD_HALF * 2) / blockMeters);
  const minCol = Math.max(0, Math.floor((rect.minX + WORLD_HALF) / blockMeters));
  const maxCol = Math.min(blocksPerSide - 1, Math.floor((rect.maxX + WORLD_HALF) / blockMeters));
  const minRow = Math.max(0, Math.floor((rect.minZ + WORLD_HALF) / blockMeters));
  const maxRow = Math.min(blocksPerSide - 1, Math.floor((rect.maxZ + WORLD_HALF) / blockMeters));
  if (maxCol < minCol || maxRow < minRow) return;
  for (let row = minRow; row <= maxRow; row += 1) {
    for (let col = minCol; col <= maxCol; col += 1) {
      const minX = col * blockMeters - WORLD_HALF;
      const minZ = row * blockMeters - WORLD_HALF;
      const stop = visit(col, row, { minX, minZ, maxX: minX + blockMeters, maxZ: minZ + blockMeters });
      if (stop === false) return;
    }
  }
}

function pointInRect(x: number, z: number, rect: WorldRect): boolean {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}

function blockEntitiesFor(block: InternalBlock, allowed: Set<EntityType>): WorldEntity[] {
  const out: WorldEntity[] = [];
  if (allowed.has("building")) {
    for (const entity of block.buildingEntities) out.push(entity);
  }
  out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return out;
}

export function iterateRect(
  data: WorldData,
  rect: WorldRect,
  types: readonly EntityType[] | undefined,
  visit: (entity: WorldEntity, chunk: { bx: number; bz: number }) => void | boolean,
): void {
  const store = asStore(data);
  const allowed = new Set<EntityType>(types ?? ["building"]);
  let stopped = false;
  forEachBlockInRect(rect, DATA_HIERARCHY.block, (bx, bz) => {
    if (stopped) return false;
    const block = getBlock(store, bx, bz);
    if (block) {
      for (const entity of blockEntitiesFor(block, allowed)) {
        if (!pointInRect(entity.x, entity.z, rect)) continue;
        const res = visit(entity, { bx, bz });
        if (res === false) {
          stopped = true;
          return false;
        }
      }
    }
    return undefined;
  });
}

export function entitiesInRect(
  data: WorldData,
  rect: WorldRect,
  types?: readonly EntityType[],
): WorldEntity[] {
  const map = new Map<string, WorldEntity>();
  iterateRect(data, rect, types, (entity) => {
    map.set(entity.key, entity);
  });
  return [...map.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function forEachBuildingInRect(
  data: WorldData,
  rect: WorldRect,
  visit: (record: WorldBuildingRecord) => void | boolean,
): void {
  const store = asStore(data);
  let stopped = false;
  forEachBlockInRect(rect, DATA_HIERARCHY.block, (bx, bz) => {
    if (stopped) return false;
    const block = getBlock(store, bx, bz);
    if (!block) return undefined;
    for (let i = 0; i < block.buildings.length; i += 1) {
      const rec = block.buildings[i];
      if (!pointInRect(rec.x, rec.z, rect)) continue;
      if (visit(rec) === false) {
        stopped = true;
        return false;
      }
    }
    return undefined;
  });
}

export function buildingsInRect(
  data: WorldData,
  rect: WorldRect,
  opts?: { cityTownOnly?: boolean; inFootprint?: boolean },
): WorldBuildingRecord[] {
  const store = asStore(data);
  const out: WorldBuildingRecord[] = [];
  forEachBlockInRect(rect, DATA_HIERARCHY.block, (bx, bz) => {
    const block = getBlock(store, bx, bz);
    if (!block) return;
    for (const rec of block.buildings) {
      if (!pointInRect(rec.x, rec.z, rect)) continue;
      if (opts?.cityTownOnly && !rec.inCityTownFootprint) continue;
      if (opts?.inFootprint) {
        const site = regionAt(store.seed, rec.x, rec.z);
        if (!insideFootprint(site, rec.x, rec.z)) continue;
      }
      out.push(rec);
    }
    return undefined;
  });
  out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return out;
}

export function wholeBuildingOf(_data: WorldData, record: WorldBuildingRecord): WholeBuildingProjection {
  return record.whole;
}

export function dataCountsInRect(data: WorldData, rect: WorldRect): { buildings: number; regions: number } {
  let buildings = 0;
  iterateRect(data, rect, undefined, () => {
    buildings += 1;
  });
  const minCol = Math.max(0, Math.floor((rect.minX + WORLD_HALF) / 6144));
  const maxCol = Math.min(15, Math.floor((rect.maxX - 1e-6 + WORLD_HALF) / 6144));
  const minRow = Math.max(0, Math.floor((rect.minZ + WORLD_HALF) / 6144));
  const maxRow = Math.min(15, Math.floor((rect.maxZ - 1e-6 + WORLD_HALF) / 6144));
  const regions = maxCol < minCol || maxRow < minRow ? 0 : (maxCol - minCol + 1) * (maxRow - minRow + 1);
  return { buildings, regions };
}

export function pinRect(data: WorldData, rect: WorldRect): () => void {
  const store = asStore(data);
  const keys: string[] = [];
  forEachBlockInRect(rect, DATA_HIERARCHY.block, (bx, bz) => {
    keys.push(blockKeyOf(bx, bz));
    return undefined;
  });
  for (const key of keys) store.pins.set(key, (store.pins.get(key) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const key of keys) {
      const n = (store.pins.get(key) ?? 0) - 1;
      if (n <= 0) store.pins.delete(key);
      else store.pins.set(key, n);
    }
  };
}

export function stats(data: WorldData): WorldDataStats {
  const store = asStore(data);
  const pinnedBlocks = store.pins.size;
  const cacheSizes = {
    blocks: store.blocks.size,
    records: store.records.size,
  };
  const memoryEstimateBytes = cacheSizes.blocks * 8192 + cacheSizes.records * 256;
  return {
    blockBuilds: store.counters.blockBuilds,
    blockHits: store.counters.blockHits,
    recordHits: store.counters.recordHits,
    recordMisses: store.counters.recordMisses,
    evictions: store.counters.evictions,
    pinnedBlocks,
    cacheSizes,
    memoryEstimateBytes,
  };
}
