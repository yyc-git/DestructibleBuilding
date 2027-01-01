/** 破坏壳层纯逻辑（移植自 arena-port / map-levels，保持原版口径）。 */

export type PartLike = { dead?: boolean; f?: number; kind?: string };
export type BlockLike = {
  x: number;
  z: number;
  floors: number;
  park?: boolean;
  parts: PartLike[];
  failed?: number;
  lost?: number;
  layers?: PartLike[][];
  tiles?: unknown[];
  shell?: number;
  outer?: boolean;
  facades?: unknown[];
  lamps?: unknown[];
  kind?: string;
  retail?: boolean;
  traditional?: boolean;
  style?: number;
  variant?: number;
  design?: number;
  channel?: number;
  back?: boolean;
  brand?: number;
  address?: number;
};

export interface StubBlock {
  x: number;
  z: number;
  park: true;
  floors: 0;
  parts: PartLike[];
  failed: number;
  lost: number;
  layers: PartLike[][];
  shell: number;
  tiles: unknown[];
}

export const BLOCK_HALF = 9;
export const FLOOR_HEIGHT = 3.6;
export const CITY_GRID = 10;

export function damageStats(block: Pick<BlockLike, "parts"> | null | undefined) {
  const parts = (block && block.parts) || [];
  const total = parts.length;
  let dead = 0;
  for (const part of parts) if (part && part.dead) dead++;
  return { total, dead, pct: total > 0 ? (dead / total) * 100 : 0 };
}

export interface PendingEntry {
  b: unknown;
  f?: number;
  after: number;
  paced?: boolean;
  pieces?: unknown;
  [key: string]: unknown;
}

/** 原版 drawDamageLayers 损伤绘制口径（K7Layer.drawDamageLayers 每帧消费）。 */
export function drawDamageLayers(
  edges: { draw(a: unknown, b: unknown): void } | null | undefined,
  rubble: { draw(): void } | null | undefined,
  cameraPosition: unknown,
): void {
  if (edges) edges.draw(cameraPosition, cameraPosition);
  if (rubble) rubble.draw();
}

export function stubBlock(o: number, s: number, origin: number = -144): StubBlock {
  return {
    x: 32 * o + origin,
    z: 32 * s + origin,
    park: true,
    floors: 0,
    parts: [],
    failed: Number.POSITIVE_INFINITY,
    lost: 0,
    layers: [],
    shell: 0,
    tiles: [],
  };
}

export function cityGridFor(
  cells: readonly { o: number; s: number; block?: BlockLike }[],
  grid = CITY_GRID,
  origin: number = -144,
): BlockLike[] {
  const out: BlockLike[] = [];
  for (let o = 0; o < grid; o += 1) {
    for (let s = 0; s < grid; s += 1) out.push(stubBlock(o, s, origin));
  }
  for (const cell of cells) {
    if (cell.o < 0 || cell.o >= grid || cell.s < 0 || cell.s >= grid) continue;
    out[cell.o * grid + cell.s] = cell.block ?? stubBlock(cell.o, cell.s, origin);
  }
  return out;
}

/** 账本条目是否含可回放的 K7 进度（pristine 无 deadParts/pending/partDamage/lost/collapsed；failed:0 默认值不算）。 */
export function hasReplayableProgress(
  entry:
    | {
        deadParts?: string[];
        pendingFloors?: number[];
        partDamage?: Record<string, number>;
        lost?: number;
        collapsed?: boolean;
      }
    | null
    | undefined,
): boolean {
  if (!entry) return false;
  return (
    (entry.deadParts?.length ?? 0) > 0 ||
    (entry.pendingFloors?.length ?? 0) > 0 ||
    (entry.partDamage ? Object.keys(entry.partDamage).length > 0 : false) ||
    (entry.lost ?? 0) > 0 ||
    entry.collapsed === true
  );
}

/** 账本 partial/整栋进度全量回放到 K7 block：deadParts + partDamage(p.f) + pendingFloors 同步结算 + failed/lost。
 *  pendingFloors 属于「账本快照时未完成的塌落队列」：恢复按终态同步标记该层 part dead，不重压 city.pending、不重置计时。 */
export function replayBlockProgress(
  block: BlockLike,
  entry:
    | {
        deadParts?: string[];
        pendingFloors?: number[];
        partDamage?: Record<string, number>;
        failed?: number;
        lost?: number;
      }
    | undefined,
): number {
  if (!entry) return 0;
  if (typeof entry.failed === "number" && Number.isFinite(entry.failed)) block.failed = entry.failed;
  if (typeof entry.lost === "number" && Number.isFinite(entry.lost)) block.lost = entry.lost;
  const deadParts = entry.deadParts;
  const deadSet = new Set(deadParts ?? []);
  const damage = entry.partDamage ?? {};
  const parts = block.parts ?? [];
  let deadGenBump = 0;
  const markDirty = (p: any): void => {
    for (const it of p?.items ?? []) {
      const batch = it?.b;
      if (!batch) continue;
      if (!(batch.__lodDeadDirtyBlocks instanceof Set)) batch.__lodDeadDirtyBlocks = new Set();
      batch.__lodDeadDirtyBlocks.add(block);
      if (!(batch.__lodDeadDirtyParts instanceof Map)) batch.__lodDeadDirtyParts = new Map();
      let ps = batch.__lodDeadDirtyParts.get(block);
      if (!ps) { ps = new Set(); batch.__lodDeadDirtyParts.set(block, ps); }
      ps.add(p);
    }
  };
  if (deadSet.size > 0 || Object.keys(damage).length > 0) {
    for (let i = 0; i < parts.length; i += 1) {
      const p = parts[i];
      if (!p) continue;
      const key = `p:${i}:${p.kind ?? ""}`;
      if (deadSet.has(key) && !p.dead) {
        p.dead = true;
        deadGenBump += 1;
        markDirty(p);
      }
      if (Object.prototype.hasOwnProperty.call(damage, key)) p.f = damage[key];
    }
  }
  const floors = entry.pendingFloors;
  if (floors && floors.length > 0) {
    const seen = new Set<number>();
    for (let i = 0; i < floors.length; i += 1) {
      const f = floors[i];
      if (seen.has(f)) continue;
      seen.add(f);
      const layer = block.layers?.[f] ?? [];
      for (const part of layer) {
        if (!part || part.dead) continue;
        part.dead = true;
        deadGenBump += 1;
        markDirty(part);
      }
    }
  }
  if (deadGenBump > 0) {
    const blk = block as BlockLike & { __k7DeadGen?: number };
    blk.__k7DeadGen = (blk.__k7DeadGen ?? 0) + deadGenBump;
  }
  return deadGenBump;
}

/** 从 K7 block + 塌落队列快照可持久进度（deadParts/pendingFloors/partDamage/total）；syncLedger 与 replay 对拍共用。 */
export function k7BlockProgressSnapshot(
  block: Pick<BlockLike, "parts" | "layers">,
  pending: readonly PendingEntry[],
): { deadParts: string[]; pendingFloors: number[]; partDamage: Record<string, number>; total: number } {
  const parts = block.parts ?? [];
  const deadParts: string[] = [];
  const partDamage: Record<string, number> = {};
  let total = 0;
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i];
    if (!p) continue;
    total += 1;
    const partKey = `p:${i}:${p.kind ?? ""}`;
    if (p.dead) deadParts.push(partKey);
    // vendor part.f 是楼层索引（整数 0..floors），不是损伤值；整数 f 不能写进 partDamage，否则所有完好的多层建筑都会被当成受损块。
    if (typeof p.f === "number" && p.f !== 0 && !Number.isInteger(p.f)) partDamage[partKey] = p.f;
  }
  const pendingFloors: number[] = [];
  for (const entry of pending) {
    if (entry?.b !== block) continue;
    if (typeof entry.f === "number") pendingFloors.push(entry.f);
  }
  pendingFloors.sort((a, b) => a - b);
  return { deadParts, pendingFloors, partDamage, total };
}

export function k7BlockDone(
  block: Pick<BlockLike, "failed" | "parts">,
  pending: readonly PendingEntry[],
): boolean {
  // failed===0 = 地面层失稳 → pending 覆盖 0..floors，整栋塌落完成（本包 persisted stub 口径）。
  // 注意：原版 city.collapsed 在任意楼层首次失稳都会 ++（冻结基线 21863 条件为 failed===Infinity），
  // 与「failed===0 整栋」不等价；failed>0 的半塌残楼保留为可破坏 K7、不写 destroyedCells。
  return block.failed === 0 && !pending.some((entry) => entry.b === block);
}

export interface K7BlockRecordSpec {
  x: number;
  z: number;
  floors: number;
  kind: string;
  retail: boolean;
  traditional: boolean;
  style: number;
  variant: number;
  design: number;
}

export function makeK7Block(spec: K7BlockRecordSpec): BlockLike {
  return {
    x: spec.x,
    z: spec.z,
    outer: false,
    park: false,
    lamps: [],
    parts: [],
    layers: Array.from({ length: spec.floors + 1 }, () => [] as PartLike[]),
    floors: spec.floors,
    kind: spec.kind,
    retail: spec.retail,
    traditional: spec.traditional,
    style: spec.style,
    variant: spec.variant,
    design: spec.design,
    failed: Number.POSITIVE_INFINITY,
    lost: 0,
  };
}
