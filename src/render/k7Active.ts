/** 纯逻辑：deferred block 占位工厂 + tombstone 压缩回收 + 有界 fx 图遍历（窗口常量在 K7Layer）。 */
import { makeK7Block, type BlockLike, type K7BlockRecordSpec, type PartLike } from "../core/k7Destroy";

export function isPristineBlock(
  block: { failed?: number; parts?: readonly { dead?: boolean }[] } | null | undefined,
): boolean {
  if (!block || block.failed !== Number.POSITIVE_INFINITY) return false;
  const parts = block.parts ?? [];
  for (const p of parts) if (p && p.dead) return false;
  return true;
}

/** 未激活 block 的轻量占位：保留 vendor 需要的元数据/空壳字段（park=false / floors / tiles 36 槽）。 */
export function resetBlockAsDeferred(block: BlockLike, floors?: number): BlockLike {
  const f = typeof floors === "number" ? floors : (block.floors ?? 0);
  const anyBlock = block as BlockLike & {
    tiles?: unknown[][];
    facades?: unknown[];
    __deferred?: boolean;
  };
  anyBlock.parts = [];
  anyBlock.layers = Array.from({ length: f + 1 }, () => [] as PartLike[]);
  anyBlock.tiles = Array.from({ length: f + 1 }, () => new Array<unknown>(36).fill(null));
  anyBlock.lamps = [];
  anyBlock.facades = [];
  anyBlock.shell = 0;
  anyBlock.failed = Number.POSITIVE_INFINITY;
  anyBlock.lost = 0;
  anyBlock.__deferred = true;
  return block;
}

export function deferredBlock(spec: K7BlockRecordSpec): BlockLike {
  const block = makeK7Block(spec);
  resetBlockAsDeferred(block, spec.floors);
  return block;
}

/**
 * 回收 city.parts 中的 __releasedTombstone 占位（C1-r3 R3）：原地压缩并重编号存活 part.id，
 * 同步重映射 city.broken（id / ~id 编码，冻结基线 21740/42924）。
 * 只删除 tombstone 标记项；不作弊复用/截尾（中部残留一并回收）。返回回收数量。
 *
 * C1-r4 N1/N4：
 * - 被压缩删除的 id（tombstone）在 broken 中无新下标 → 显式丢弃，不保留旧下标（旧下标会撞上压缩后的同号存活 part）。
 *   冻结口径语义：broken 只记录存活 part 的破坏状态（21740 push 存活 part.id；42924/43285 按 id 直接索引 city.parts；
 *   25812/26164 只读 .length；39554 判空；43275 slice 消费），因此丢弃已删项安全且保持长度与存活 id 域一致。
 * - 原地写回 city.broken（for 循环 + length 截断），不新建数组：冻结基线 39565 会把 city.broken 引用
 *   挂进待发消息对象，替换数组会令其持有旧 id 数组。
 */
export interface CompactReleasedPartsJob {
  city: { parts?: unknown[]; broken?: number[]; __k7DeadVer?: number };
  parts: Array<{ __releasedTombstone?: boolean; id?: number } | null>;
  broken: number[] | null;
  originalPartsLength: number;
  originalBrokenLength: number;
  deadVer: number | undefined;
  newIndex: Int32Array;
  survivors: Array<{ __releasedTombstone?: boolean; id?: number } | null>;
  nextBroken: number[] | null;
  read: number;
  brokenRead: number;
  removed: number;
  phase: 0 | 1 | 2 | 3;
  aborted: boolean;
}

export function beginCompactReleasedParts(
  city: { parts?: unknown[]; broken?: number[]; __k7DeadVer?: number } | null | undefined,
): CompactReleasedPartsJob | null {
  if (!city || !Array.isArray(city.parts)) return null;
  const parts = city.parts as Array<{ __releasedTombstone?: boolean; id?: number } | null>;
  const broken = Array.isArray(city.broken) ? city.broken : null;
  return {
    city,
    parts,
    broken,
    originalPartsLength: parts.length,
    originalBrokenLength: broken ? broken.length : 0,
    deadVer: typeof city.__k7DeadVer === "number" ? city.__k7DeadVer >>> 0 : undefined,
    newIndex: new Int32Array(parts.length).fill(-1),
    survivors: [],
    nextBroken: null,
    read: 0,
    brokenRead: 0,
    removed: 0,
    phase: 0,
    aborted: false,
  };
}

function compactJobValid(job: CompactReleasedPartsJob): boolean {
  const city = job.city;
  if (!city || city.parts !== job.parts) return false;
  if (job.parts.length !== job.originalPartsLength) return false;
  const brokenNow = Array.isArray(city.broken) ? city.broken : null;
  if (brokenNow !== job.broken) return false;
  if (job.broken && job.broken.length !== job.originalBrokenLength) return false;
  if (job.deadVer !== undefined) {
    const verNow = typeof city.__k7DeadVer === "number" ? city.__k7DeadVer >>> 0 : undefined;
    if (verNow !== job.deadVer) return false;
  }
  return true;
}

export function stepCompactReleasedParts(job: CompactReleasedPartsJob, budgetMs = Infinity): boolean {
  if (job.aborted || job.phase === 3) return true;
  const start = budgetMs === Infinity ? 0 : performance.now();
  let work = 0;
  for (;;) {
    if (!compactJobValid(job)) {
      job.aborted = true;
      return true;
    }
    if (job.phase === 0) {
      const parts = job.parts;
      const survivors = job.survivors;
      const newIndex = job.newIndex;
      let read = job.read;
      let removed = job.removed;
      while (read < parts.length) {
        const p = parts[read];
        if (p && p.__releasedTombstone) removed += 1;
        else {
          newIndex[read] = survivors.length;
          survivors.push(p);
        }
        read += 1;
        work += 1;
        if (budgetMs !== Infinity && (budgetMs <= 0 || (work & 63) === 0) && performance.now() - start >= budgetMs) break;
      }
      job.read = read;
      job.removed = removed;
      if (read < parts.length) return false;
      job.phase = 1;
    }
    if (job.phase === 1) {
      if (!(job.removed > 0) || !job.broken || job.broken.length === 0) {
        job.phase = 2;
      } else {
        const broken = job.broken;
        const newIndex = job.newIndex;
        const len = newIndex.length;
        const next = job.nextBroken ?? (job.nextBroken = []);
        let br = job.brokenRead;
        while (br < broken.length) {
          const code = broken[br];
          const negative = code < 0;
          const idx = negative ? ~code : code;
          const nx = idx >= 0 && idx < len ? newIndex[idx] : -1;
          if (nx >= 0) next.push(negative ? ~nx : nx);
          br += 1;
          work += 1;
          if (budgetMs !== Infinity && (budgetMs <= 0 || (work & 63) === 0) && performance.now() - start >= budgetMs) break;
        }
        job.brokenRead = br;
        if (br < broken.length) return false;
        job.phase = 2;
      }
    }
    if (job.phase === 2) {
      if (!compactJobValid(job)) {
        job.aborted = true;
        return true;
      }
      const parts = job.parts;
      const survivors = job.survivors;
      for (let i = 0; i < survivors.length; i += 1) {
        const p = survivors[i];
        parts[i] = p;
        if (p && typeof p === "object") p.id = i;
      }
      parts.length = survivors.length;
      if (job.removed > 0 && job.broken) {
        const next = job.nextBroken ?? [];
        const broken = job.broken;
        for (let i = 0; i < next.length; i += 1) broken[i] = next[i];
        broken.length = next.length;
      }
      job.phase = 3;
      return true;
    }
  }
}

export function compactReleasedParts(
  city: { parts?: unknown[]; broken?: number[]; __k7DeadVer?: number } | null | undefined,
): number {
  const job = beginCompactReleasedParts(city);
  if (!job) return 0;
  while (!stepCompactReleasedParts(job)) {}
  return job.aborted ? 0 : job.removed;
}

export interface FxWalkStats {
  walked: number;
  skipped: number;
  maxDepth: number;
}

export interface FxWalkOptions {
  maxDepth: number;
  budget: number;
}

const FX_WALK_SKIP_KEYS = new Set([
  "parent",
  "city",
  "fx",
  "scene",
  "audio",
  "root",
  "ctx",
  "buffer",
  "source",
]);

/**
 * 有界对象图遍历（C1-r4 N3/N5，纯逻辑可单测）：沿 fx 对象图释放池/样式对象时防止无界递归/泄漏。
 * - graphSeen 在预算/深度判断之前登记：每个对象节点最多计入 walked 或 skipped 一次（重复引用不重复计 skipped）。
 * - skipped 语义：遇到但因 budget<=0 或 depth>maxDepth 未被访问（= 未被释放）的**前沿节点数**；
 *   被跳过的节点不再展开其子树，故 skipped 是未释放节点数的下界/上限口径（每个已见节点最多 1）。
 * - visit 在节点计入 walked 后调用；遍历分支按 duck-typing 判定（isTexture/isMaterial/isBufferGeometry/isObject3D）。
 */
export function walkFxGraph(
  root: unknown,
  options: FxWalkOptions,
  visit: (value: any, depth: number) => void,
): FxWalkStats {
  const stats: FxWalkStats = { walked: 0, skipped: 0, maxDepth: 0 };
  const graphSeen = new Set<unknown>();
  let budget = options.budget;
  const walk = (v: any, depth: number): void => {
    if (!v || typeof v !== "object") return;
    if (graphSeen.has(v)) return;
    graphSeen.add(v);
    if (budget <= 0 || depth > options.maxDepth) {
      stats.skipped += 1;
      return;
    }
    budget -= 1;
    stats.walked += 1;
    if (depth > stats.maxDepth) stats.maxDepth = depth;
    visit(v, depth);
    if (v.isTexture || v.isMaterial || v.isBufferGeometry) return;
    if (v.isObject3D) {
      for (const c of v.children ?? []) walk(c, depth + 1);
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    if (v instanceof Map) {
      for (const [k, val] of v) {
        walk(k, depth + 1);
        walk(val, depth + 1);
      }
      return;
    }
    if (v instanceof Set) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    if (ArrayBuffer.isView(v)) return;
    for (const [k, val] of Object.entries(v)) {
      if (FX_WALK_SKIP_KEYS.has(k)) continue;
      walk(val, depth + 1);
    }
  };
  walk(root, 0);
  return stats;
}
