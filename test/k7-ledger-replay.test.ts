// bug-files: demos/v3-1-1-demo/src/core/destroyLedger.ts demos/v3-1-1-demo/src/core/k7Destroy.ts
// test-change: C2b 从 k7-lod-replay 迁出账本/replay 覆盖（hasReplayableProgress 9 条 + partial replay 往返）
import { LAYOUT_SEED } from "../src/core/layout";
import { createLedger, applyK7Progress, resolveEntityState } from "../src/core/destroyLedger";
import {
  hasReplayableProgress,
  replayBlockProgress,
  k7BlockProgressSnapshot,
  type BlockLike,
  type PartLike,
  type PendingEntry,
} from "../src/core/k7Destroy";

describe("账本回放（destroyLedger/k7Destroy）", () => {
  test("pristine 账本条目无 K7 进度：hasReplayableProgress 不把 failed:0 默认值当 done", () => {
    expect(hasReplayableProgress(null)).toBe(false);
    expect(hasReplayableProgress(undefined)).toBe(false);
    expect(hasReplayableProgress({})).toBe(false);
    expect(hasReplayableProgress({ deadParts: [], pendingFloors: [], partDamage: {}, lost: 0, collapsed: false })).toBe(false);
    expect(hasReplayableProgress({ deadParts: ["p:0:wall"] })).toBe(true);
    expect(hasReplayableProgress({ pendingFloors: [1] })).toBe(true);
    expect(hasReplayableProgress({ partDamage: { "p:1:slab": 0.4 } })).toBe(true);
    expect(hasReplayableProgress({ lost: 1 })).toBe(true);
    expect(hasReplayableProgress({ collapsed: true })).toBe(true);
  });

  test("partial 账本 replay：pendingFloors 同步结算（该层 part 标 dead，不重排队 city.pending），deadParts/partDamage 逐项回放", () => {
    const ledger = createLedger();
    const key = "b:1536,1536";
    applyK7Progress(ledger, LAYOUT_SEED, key, {
      deadParts: ["p:0:wall", "p:2:slab"],
      pendingFloors: [1],
      partDamage: { "p:1:slab": 0.45 },
      failed: 2,
      lost: 1,
      hp: 150,
      collapsed: false,
      stage: "stressing",
    });
    const st = resolveEntityState(ledger, LAYOUT_SEED, key)!;
    expect(st).not.toBeNull();
    const p0: PartLike = { kind: "wall" };
    const p1: PartLike = { kind: "slab" };
    const p2: PartLike = { kind: "slab" };
    const p3: PartLike = { kind: "wall" };
    const block: BlockLike = {
      x: 0,
      z: 0,
      floors: 2,
      parts: [p0, p1, p2, p3],
      layers: [[p0], [p1], [p2]],
      failed: Number.POSITIVE_INFINITY,
      lost: 0,
    };
    const pending: PendingEntry[] = [];
    replayBlockProgress(block, ledger.entries.get(key));
    expect(block.parts.map((p) => p.dead === true)).toEqual([true, true, true, false]);
    expect(p0.dead).toBe(true);
    expect(p1.dead).toBe(true);
    expect(p2.dead).toBe(true);
    expect(p3.dead).toBeUndefined();
    expect(p1.f).toBe(0.45);
    expect(block.failed).toBe(2);
    expect(block.lost).toBe(1);
    expect(pending.length).toBe(0);
    const snap = k7BlockProgressSnapshot(block, pending);
    expect(snap.deadParts).toEqual(["p:0:wall", "p:1:slab", "p:2:slab"]);
    expect(snap.partDamage).toEqual(st.partDamage);
    expect(snap.pendingFloors).toEqual([]);
    expect(snap.total).toBe(4);
  });
});
