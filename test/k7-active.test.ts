// bug-files: demos/v3-1-1-demo/src/render/k7Active.ts demos/v3-1-1-demo/src/core/k7Destroy.ts
// test-change: C2b 窗口常量迁入 K7Layer — 删旧 160/192 窗口/k7Lod 断言；保留 deferred/compact/walkFx
// test-change: 新增性能子 feat Phase 2 激活/迟滞释放/deferredBlock 纯逻辑测试（新文件）
// real-chain: k7Layer.ts ensureActive/impactAt 兜底激活直接复用 k7Active.ts
import {
  beginCompactReleasedParts,
  compactReleasedParts,
  deferredBlock,
  isPristineBlock,
  resetBlockAsDeferred,
  stepCompactReleasedParts,
  walkFxGraph,
} from "../src/render/k7Active";
import { damageStats, k7BlockDone } from "../src/core/k7Destroy";

describe("k7Active deferredBlock 纯逻辑", () => {
  test("deferredBlock 保留 vendor 所需元数据/空壳（park=false、tiles 36 槽、failed=Infinity）", () => {
    const d = deferredBlock({
      x: -16,
      z: -16,
      floors: 2,
      kind: "h",
      retail: false,
      traditional: false,
      style: 1,
      variant: 2,
      design: 1,
    });
    expect(d.park).toBe(false);
    expect(d.floors).toBe(2);
    expect(d.parts).toEqual([]);
    expect(d.layers?.length).toBe(3);
    expect((d as unknown as { tiles: unknown[][] }).tiles.length).toBe(3);
    expect((d as unknown as { tiles: unknown[][] }).tiles[0].length).toBe(36);
    expect(d.failed).toBe(Number.POSITIVE_INFINITY);
    expect(damageStats({ parts: d.parts }).total).toBe(0);
    expect(k7BlockDone({ failed: d.failed as number, parts: d.parts }, [])).toBe(false);
  });

  test("isPristineBlock：只有 failed=Infinity 且无 dead part 才可释放", () => {
    expect(isPristineBlock({ failed: Number.POSITIVE_INFINITY, parts: [{ dead: false }, {}] })).toBe(true);
    expect(isPristineBlock({ failed: Number.POSITIVE_INFINITY, parts: [{ dead: true }] })).toBe(false);
    expect(isPristineBlock({ failed: 2, parts: [{ dead: false }] })).toBe(false);
    expect(isPristineBlock(null)).toBe(false);
  });

  test("Y5 deferredBlock/resetBlockAsDeferred：shell=0、lamps=[]、facades=[]、tiles 36 槽（city.total 不再 NaN）", () => {
    const d = deferredBlock({
      x: 0,
      z: 0,
      floors: 1,
      kind: "h",
      retail: false,
      traditional: false,
      style: 1,
      variant: 2,
      design: 1,
    });
    const anyD = d as unknown as { shell?: number; lamps?: unknown[]; facades?: unknown[]; tiles?: unknown[][] };
    expect(anyD.shell).toBe(0);
    expect(Array.isArray(anyD.lamps)).toBe(true);
    expect(anyD.lamps).toEqual([]);
    expect(anyD.facades).toEqual([]);
    expect(anyD.tiles?.length).toBe(2);
    expect(anyD.tiles?.[0]?.length).toBe(36);
    // 模拟 vendor reset 的 total 累加：shell 有限且为 0
    const total = (d.shell ?? NaN) + 1;
    expect(Number.isFinite(total)).toBe(true);
    // 复用块重置为 deferred 形态
    const reused = resetBlockAsDeferred(
      { x: 1, z: 2, floors: 2, park: false, parts: [{ dead: false }], shell: 24, lamps: [{}] },
      2,
    );
    expect(reused.parts).toEqual([]);
    expect(reused.shell).toBe(0);
    expect(reused.lamps).toEqual([]);
    expect(reused.failed).toBe(Number.POSITIVE_INFINITY);
    expect((reused as unknown as { tiles: unknown[][] }).tiles.length).toBe(3);
  });
});

describe("k7Active compactReleasedParts 压缩重映射（C1-r4 N1/N4/N6）", () => {
  test("中部 + 尾部 tombstone：存活 part 重编号 0..n-1、broken 正/负编码重映射、被删 id 条目丢弃、原地写回", () => {
    const p0 = { id: 0, kind: "a" };
    const p2 = { id: 2, kind: "b" };
    const p3 = { id: 3, kind: "c" };
    const p5 = { id: 5, kind: "d" };
    const t1 = { id: 1, __releasedTombstone: true };
    const t4 = { id: 4, __releasedTombstone: true };
    const broken = [0, 2, 3, 5, ~0, ~2, ~3, ~5, 1, ~1, 4, ~4];
    const brokenRef = broken;
    const city = { parts: [p0, t1, p2, p3, t4, p5], broken };
    const removed = compactReleasedParts(city);
    expect(removed).toBe(2);
    expect(city.parts.length).toBe(4);
    expect(city.parts).toEqual([p0, p2, p3, p5]);
    city.parts.forEach((p, i) => expect((p as { id: number }).id).toBe(i));
    expect(p0.id).toBe(0);
    expect(p2.id).toBe(1);
    expect(p3.id).toBe(2);
    expect(p5.id).toBe(3);
    // N4：原地写回（引用不变），不能替换新数组
    expect(city.broken).toBe(brokenRef);
    // N1：指向 tombstone 旧 id(1,4) 的正/负编码条目被丢弃，不保留旧下标
    expect(city.broken).toEqual([0, 1, 2, 3, ~0, ~1, ~2, ~3]);
  });

  test("仅尾部 tombstone：重映射 + 返回回收数；越界/已删 id 丢弃", () => {
    const p0 = { id: 0 };
    const p1 = { id: 1 };
    const t2 = { id: 2, __releasedTombstone: true };
    const t3 = { id: 3, __releasedTombstone: true };
    const city = { parts: [p0, p1, t2, t3], broken: [0, 1, ~1, 2, ~2, 3, ~3, 99, ~99] };
    expect(compactReleasedParts(city)).toBe(2);
    expect(city.parts).toEqual([p0, p1]);
    expect(p0.id).toBe(0);
    expect(p1.id).toBe(1);
    expect(city.broken).toEqual([0, 1, ~1]);
  });

  test("无 tombstone：返回 0、parts/broken 引用与内容不变", () => {
    const parts = [{ id: 0 }, { id: 1 }];
    const broken = [0, ~1];
    const city = { parts, broken };
    expect(compactReleasedParts(city)).toBe(0);
    expect(city.parts).toBe(parts);
    expect(city.broken).toBe(broken);
    expect(city.broken).toEqual([0, ~1]);
  });

  test("全 tombstone：parts 清空、broken 清空；空/异常入参安全返回 0", () => {
    const city = { parts: [{ __releasedTombstone: true }, { __releasedTombstone: true }], broken: [0, ~1] };
    expect(compactReleasedParts(city)).toBe(2);
    expect(city.parts).toEqual([]);
    expect(city.broken).toEqual([]);
    expect(compactReleasedParts(null)).toBe(0);
    expect(compactReleasedParts(undefined)).toBe(0);
    expect(compactReleasedParts({})).toBe(0);
  });

  test("分帧任务：budget=0 多步推进，结果/引用与同步一致", () => {
    const p0 = { id: 0, kind: "a" };
    const p2 = { id: 2, kind: "b" };
    const p4 = { id: 4, kind: "c" };
    const t1 = { id: 1, __releasedTombstone: true };
    const t3 = { id: 3, __releasedTombstone: true };
    const parts = [p0, t1, p2, t3, p4];
    const broken = [0, 2, 4, ~0, ~2, ~4, 1, ~1, 3, ~3, 99];
    const brokenRef = broken;
    const city = { parts, broken, __k7DeadVer: 7 };
    const job = beginCompactReleasedParts(city);
    expect(job).not.toBeNull();
    let steps = 0;
    while (!stepCompactReleasedParts(job!, 0)) {
      steps += 1;
      expect(steps).toBeLessThan(1000);
    }
    expect(steps).toBeGreaterThan(1);
    expect(job!.aborted).toBe(false);
    expect(job!.removed).toBe(2);
    expect(city.parts).toBe(parts);
    expect(city.parts).toEqual([p0, p2, p4]);
    expect(p0.id).toBe(0);
    expect(p2.id).toBe(1);
    expect(p4.id).toBe(2);
    expect(city.broken).toBe(brokenRef);
    expect(city.broken).toEqual([0, 1, 2, ~0, ~1, ~2]);
  });

  test("分帧任务：中途 deadVer 变化则 abort 且不提交 live 状态", () => {
    const p0 = { id: 0 };
    const t1 = { id: 1, __releasedTombstone: true };
    const p2 = { id: 2 };
    const parts = [p0, t1, p2];
    const broken = [0, ~1, 2];
    const city = { parts, broken, __k7DeadVer: 3 };
    const job = beginCompactReleasedParts(city)!;
    expect(stepCompactReleasedParts(job, 0)).toBe(false);
    city.__k7DeadVer = 4;
    expect(stepCompactReleasedParts(job, 0)).toBe(true);
    expect(job.aborted).toBe(true);
    expect(city.parts).toBe(parts);
    expect(city.parts).toEqual([p0, t1, p2]);
    expect(p0.id).toBe(0);
    expect(p2.id).toBe(2);
    expect(city.broken).toBe(broken);
    expect(city.broken).toEqual([0, ~1, 2]);
  });
});

describe("k7Active walkFxGraph 有界遍历（C1-r4 N3/N5）", () => {
  test("超深度：超过 maxDepth 的节点计入 skipped（每个节点最多一次），visited 不含被跳过节点", () => {
    const leaf = {};
    const root = { a: { b: { c: leaf } } };
    const visited: unknown[] = [];
    const stats = walkFxGraph(root, { maxDepth: 1, budget: 100 }, (v) => visited.push(v));
    expect(stats.walked).toBe(2);
    expect(stats.skipped).toBe(1);
    expect(stats.maxDepth).toBe(1);
    expect(visited).toEqual([root, root.a]);
  });

  test("超预算：budget 截断后其余节点计入 skipped（删 skipped += 1 必 RED）", () => {
    const children = Array.from({ length: 10 }, () => ({}));
    const root = { children };
    const visited: unknown[] = [];
    const stats = walkFxGraph(root, { maxDepth: 5, budget: 3 }, (v) => visited.push(v));
    expect(stats.walked).toBe(3);
    expect(stats.skipped).toBe(9);
    expect(stats.maxDepth).toBe(2);
    expect(visited.length).toBe(3);
  });

  test("重复引用只计一次 skipped（graphSeen 先于预算判断登记）", () => {
    const shared = {};
    const root = { x: shared, y: shared, z: shared };
    const stats = walkFxGraph(root, { maxDepth: 5, budget: 1 }, () => undefined);
    expect(stats.walked).toBe(1);
    expect(stats.skipped).toBe(1);
  });

  test("正常预算：visited 覆盖全部对象节点、skipped=0、maxDepth 正确；Map/Set/Array/Object3D children 均遍历", () => {
    const child = { v: 1 };
    const fakeMesh = { isObject3D: true, children: [child] };
    const map = new Map([["k", { m: 1 }]]);
    const set = new Set([{ s: 1 }]);
    const root = { arr: [{ a: 1 }], map, set, mesh: fakeMesh, skip: 0 };
    const visited: any[] = [];
    const stats = walkFxGraph(root, { maxDepth: 10, budget: 1000 }, (v) => visited.push(v));
    expect(stats.skipped).toBe(0);
    expect(stats.maxDepth).toBe(2);
    expect(visited.length).toBe(stats.walked);
    expect(visited).toContain(child);
    expect(visited).toContain(fakeMesh);
    expect(visited).toContain(map.get("k"));
  });
});
