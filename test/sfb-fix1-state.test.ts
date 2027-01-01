// bug-files: demos/v3-1-1-demo/src/core/destroyLedger.ts, demos/v3-1-1-demo/src/core/k7Destroy.ts, demos/v3-1-1-demo/src/core/l3Window.ts
// test-change: FIX1-C 破坏回放补全（账本 pendingFloors/partDamage + replayBlockProgress 全量 + 重建回放一致）；C-fix0 旧 window/mapPlan/k7WindowSlide 断言迁至 windowBlockSpecAt 单源 + 退役滑窗断言
// real-chain: k7TileHost.reconcileFromLedger -> syncLedger -> replayBlockProgress；E2E 见 scripts/rewrite-equivalence.mjs（账本/replay 对拍）
import { LAYOUT_SEED } from "../src/core/layout";
import { windowBlockSpecAt } from "../src/core/l3Window";
import { createLedger, applyK7Progress, resolveEntityState } from "../src/core/destroyLedger";
import {
  replayBlockProgress,
  k7BlockProgressSnapshot,
  k7BlockDone,
  type BlockLike,
  type PendingEntry,
} from "../src/core/k7Destroy";

function sampleBuildingCells(limit: number): Array<{ col: number; row: number }> {
  const out: Array<{ col: number; row: number }> = [];
  for (let col = 1480; col < 1620 && out.length < limit; col += 3) {
    for (let row = 1480; row < 1620 && out.length < limit; row += 3) {
      if (!windowBlockSpecAt(LAYOUT_SEED, col, row)) continue;
      out.push({ col, row });
    }
  }
  return out;
}

describe("FIX1-C 破坏账本 K7 持久字段与全量回放", () => {
  test("applyK7Progress 落盘 pendingFloors/partDamage 且 resolveEntityState 逐项保留", () => {
    const cells = sampleBuildingCells(2);
    expect(cells.length).toBe(2);
    const key = `b:${cells[0].col},${cells[0].row}`;
    const otherKey = `b:${cells[1].col},${cells[1].row}`;
    expect(otherKey).not.toBe(key);
    const ledger = createLedger();
    applyK7Progress(ledger, LAYOUT_SEED, key, {
      deadParts: ["p:0:wall", "p:2:slab"],
      pendingFloors: [1, 0],
      partDamage: { "p:1:slab": 0.45, "p:3:wall": 0.2 },
      failed: 2,
      lost: 1,
      hp: 150,
      collapsed: false,
      stage: "stressing",
    });
    const st = resolveEntityState(ledger, LAYOUT_SEED, key);
    expect(st).not.toBeNull();
    expect(st!.deadParts).toEqual(["p:0:wall", "p:2:slab"]);
    expect(st!.pendingFloors).toEqual([1, 0]);
    expect(st!.partDamage).toEqual({ "p:1:slab": 0.45, "p:3:wall": 0.2 });
    expect(st!.failed).toBe(2);
    expect(st!.lost).toBe(1);
    expect(st!.hp).toBe(150);
    expect(st!.collapsed).toBe(false);
    // 后续 patch 省略字段时保留既有 K7 持久态
    applyK7Progress(ledger, LAYOUT_SEED, key, { failed: 1, lost: 2, hp: 80 });
    const st2 = resolveEntityState(ledger, LAYOUT_SEED, key);
    expect(st2!.pendingFloors).toEqual([1, 0]);
    expect(st2!.partDamage).toEqual({ "p:1:slab": 0.45, "p:3:wall": 0.2 });
    expect(st2!.deadParts).toEqual(["p:0:wall", "p:2:slab"]);
    expect(st2!.failed).toBe(1);
    // 账本初始态（无条目）默认空数组/空对象，形状一致
    const initial = resolveEntityState(ledger, LAYOUT_SEED, otherKey);
    expect(initial!.pendingFloors).toEqual([]);
    expect(initial!.partDamage).toEqual({});
  });

  test("replayBlockProgress 全量回放：deadParts + partDamage(p.f) + pendingFloors 队列 + failed/lost", () => {
    const ledger = createLedger();
    const cells = sampleBuildingCells(1);
    expect(cells.length).toBe(1);
    const key = `b:${cells[0].col},${cells[0].row}`;
    applyK7Progress(ledger, LAYOUT_SEED, key, {
      deadParts: ["p:0:wall", "p:2:wall"],
      pendingFloors: [0, 1, 2],
      partDamage: { "p:1:slab": 0.6 },
      failed: 0,
      lost: 3,
      hp: 0,
      collapsed: false,
      stage: "stressing",
    });
    const block: BlockLike = {
      x: 0,
      z: 0,
      floors: 2,
      parts: [{ kind: "wall" }, { kind: "slab" }, { kind: "wall" }, { kind: "slab" }],
      layers: [
        [{ kind: "wall" }, { kind: "slab" }],
        [{ kind: "wall" }],
        [{ kind: "slab" }],
      ],
      failed: Number.POSITIVE_INFINITY,
      lost: 0,
    };
    const pending: PendingEntry[] = [];
    replayBlockProgress(block, ledger.entries.get(key));
    expect(block.parts.map((p) => p.dead === true)).toEqual([true, false, true, false]);
    expect(block.parts[1].f).toBe(0.6);
    expect(block.failed).toBe(0);
    expect(block.lost).toBe(3);
    expect(block.parts[0].f).toBeUndefined();
    // pendingFloors 同步结算：不重压 pending 队列，对应层 part 直接标记 dead
    expect(pending.length).toBe(0);
    expect(block.layers!.map((layer) => layer.map((p) => p.dead === true))).toEqual([[true, true], [true], [true]]);
    expect(k7BlockDone(block, pending)).toBe(true);
    // 重复回放幂等
    replayBlockProgress(block, ledger.entries.get(key));
    expect(pending.length).toBe(0);
    expect(block.layers!.map((layer) => layer.map((p) => p.dead === true))).toEqual([[true, true], [true], [true]]);
    const snap = k7BlockProgressSnapshot(block, pending);
    const st = resolveEntityState(ledger, LAYOUT_SEED, key)!;
    expect(snap.deadParts).toEqual(st.deadParts);
    expect(snap.pendingFloors).toEqual([]);
    expect(snap.partDamage).toEqual(st.partDamage);
    expect(snap.total).toBe(4);
  });

  test("重建 block 后按账本回放：deadParts/pending/failed/hp/p.f 与账本逐项相等", () => {
    const cells = sampleBuildingCells(1);
    expect(cells.length).toBe(1);
    const spec = windowBlockSpecAt(LAYOUT_SEED, cells[0].col, cells[0].row)!;
    expect(spec).not.toBeNull();
    const key = `b:${spec.col},${spec.row}`;

    const ledger = createLedger();
    applyK7Progress(ledger, LAYOUT_SEED, key, {
      deadParts: ["p:0:wall"],
      pendingFloors: [0, 1],
      partDamage: { "p:1:slab": 0.35 },
      failed: 2,
      lost: 1,
      hp: 150,
      collapsed: false,
      stage: "stressing",
    });

    // 重建/换窗后按 spec 重建 block，再按账本回放：与账本逐项一致
    const rebuilt: BlockLike = {
      x: spec.localX,
      z: spec.localZ,
      floors: spec.floors,
      parts: [{ kind: "wall" }, { kind: "slab" }, { kind: "wall" }],
      layers: [[{ kind: "wall" }], [{ kind: "slab" }]],
      failed: Number.POSITIVE_INFINITY,
      lost: 0,
    };
    const pending: PendingEntry[] = [];
    const entry = ledger.entries.get(key);
    replayBlockProgress(rebuilt, entry);
    const st = resolveEntityState(ledger, LAYOUT_SEED, key)!;
    const deadCount = rebuilt.parts.filter((p) => p.dead === true).length;
    expect(deadCount).toBe(st.deadParts.length);
    expect(deadCount).toBe(1);
    expect(rebuilt.parts[1].f).toBe(st.partDamage["p:1:slab"]);
    expect(rebuilt.failed).toBe(st.failed);
    expect(rebuilt.lost).toBe(st.lost);
    expect(rebuilt.layers!.map((layer) => layer.map((p) => p.dead === true))).toEqual([[true], [true]]);
    expect(pending.length).toBe(0);
    expect(k7BlockDone(rebuilt, pending)).toBe(false);
    expect(st.hp).toBe(150);
    expect(st.collapsed).toBe(false);
    const snap = k7BlockProgressSnapshot(rebuilt, pending);
    expect(snap.deadParts).toEqual(st.deadParts);
    expect(snap.pendingFloors).toEqual([]);
    expect(snap.partDamage).toEqual(st.partDamage);
    // 重复回放幂等：不重复标记
    replayBlockProgress(rebuilt, entry);
    expect(rebuilt.layers!.map((layer) => layer.map((p) => p.dead === true))).toEqual([[true], [true]]);
  });

  test("k7BlockProgressSnapshot 只收当前 block 的 pending 楼层、忽略 0/falsy 进度并排序", () => {
    const a: BlockLike = {
      x: 0,
      z: 0,
      floors: 1,
      parts: [{ kind: "wall", dead: true }, { kind: "slab", f: 0 }, { kind: "wall", f: 0.5 }],
      failed: 1,
      lost: 0,
    };
    const b: BlockLike = { x: 0, z: 0, floors: 0, parts: [], failed: Number.POSITIVE_INFINITY, lost: 0 };
    const pending: PendingEntry[] = [
      { b: a, f: 2, after: 0 },
      { b: b, f: 0, after: 0 },
      { b: a, f: 1, after: 0 },
    ];
    const snap = k7BlockProgressSnapshot(a, pending);
    expect(snap.deadParts).toEqual(["p:0:wall"]);
    expect(snap.partDamage).toEqual({ "p:2:wall": 0.5 });
    expect(snap.pendingFloors).toEqual([1, 2]);
    expect(snap.total).toBe(3);
  });
});
