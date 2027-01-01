// bug-files: demos/v3-1-1-demo/src/core/k7Impact.ts
import {
  BUILDING_IDS,
  impactParams,
  impactHitTest,
  impactHitTestDetailed,
  buildingPartBox,
  activeChunkRefs,
  worldToChunk,
  chunkWorldRect,
  checkGlbCollision,
  type PartBox,
  type GlbInstance,
} from "../src/core/k7Impact";
import { hugeAabbOf } from "../src/core/footstep";

describe("整栋 glb 建筑清单与 chunk 辅助", () => {
  test("50 个 id 去重", () => {
    expect(BUILDING_IDS.length).toBe(50);
    expect(new Set(BUILDING_IDS).size).toBe(50);
  });

  test("chunk 辅助函数：全局 chunk 世界坐标/世界→chunk/active chunk 引用", () => {
    expect(worldToChunk(3, 0, 0)).toEqual({ cx: 384, cz: 384 });
    expect(chunkWorldRect(3, 384, 384)).toEqual({ minX: 0, minZ: 0, maxX: 128, maxZ: 128 });
    expect(activeChunkRefs(3, { cx: 384, cz: 384 }).length).toBe(9);
    expect(worldToChunk(4, 0, 0)).toEqual({ cx: 48, cz: 48 });
    expect(chunkWorldRect(4, 48, 48)).toEqual({ minX: 0, minZ: 0, maxX: 1024, maxZ: 1024 });
    expect(activeChunkRefs(4, { cx: 48, cz: 48 }).length).toBe(9);
  });
});

describe("impactParams 与冻结口径逐字一致", () => {
  test("walk / jump / stomp / grind 分支", () => {
    const walk = impactParams(4.6683, 12.32, { kind: "walk", height: 44, power: 0.015 });
    expect(walk.s).toBe(true);
    expect(walk.a).toBe(0.015);
    expect(walk.r).toBeCloseTo(44 * 0.43, 9);
    expect(walk.l).toBeCloseTo(Math.min(4.6683 * 0.79, 44 * (0.075 + 0.118 * 0.015)), 9);
    const jump = impactParams(4.6683, 12.32, { kind: "jump", height: 44, power: 0.015 });
    expect(jump.r).toBeCloseTo(44 * 1.08, 9);
    const stomp = impactParams(10, 10, { kind: "stomp", height: 44, power: 0.5 });
    expect(stomp.r).toBeCloseTo(44 * (0.54 + 0.48 * 0.5), 9);
    expect(stomp.l).toBeCloseTo(Math.min(10 * 0.79, 44 * (0.075 + 0.118 * 0.5)), 9);
    const grind = impactParams(10, 10, { kind: "grind", height: 44, power: 0.5 });
    expect(grind.s).toBe(false);
    expect(grind.r).toBe(0);
    expect(grind.l).toBe(0);
    const zeroHeight = impactParams(10, 10, { kind: "walk", height: 0, power: 0.5 });
    expect(zeroHeight.s).toBe(false);
    expect(zeroHeight.r).toBe(0);
    const noInfo = impactParams(10, 10, undefined);
    expect(noInfo.s).toBe(false);
    expect(noInfo.a).toBe(0);
  });
});

describe("impactHitTest 与 K7.impact 闭包 d(f,u) 逐项一致", () => {
  const t = 4.6683;
  const n = 12.32;
  const info = { kind: "walk", height: 44, power: 0.015 };

  test("buildingPartBox 字段", () => {
    const box = buildingPartBox({ min: { x: 10, y: 0, z: 10 }, max: { x: 20, y: 18, z: 20 } });
    expect(box.x).toBe(15);
    expect(box.y).toBe(9);
    expect(box.z).toBe(15);
    expect(box.w).toBe(10);
    expect(box.d).toBe(10);
    expect(box.h).toBe(18);
    expect(box.minY).toBe(0);
    expect(box.maxY).toBe(18);
    expect(box.dead).toBe(false);
  });

  test("远离样本 p=m=10,g=0 未命中；贴合样本命中；grind ellipsoid 命中", () => {
    const e = { x: 0, y: 0, z: 0 };
    const far = buildingPartBox({ min: { x: 10, y: 0, z: 10 }, max: { x: 20, y: 18, z: 20 } });
    const farDetail = impactHitTestDetailed(e, t, n, info, far);
    expect(farDetail.p).toBe(10);
    expect(farDetail.m).toBe(10);
    expect(farDetail.g).toBe(0);
    expect(farDetail.p * farDetail.p + farDetail.m * farDetail.m).toBe(200);
    expect(farDetail.l * farDetail.l).toBeLessThan(12);
    expect(farDetail.r).toBeCloseTo(44 * 0.43, 9);
    expect(impactHitTest(e, t, n, info, far)).toBe(false);

    const near = buildingPartBox({ min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 18, z: 10 } });
    const nearDetail = impactHitTestDetailed(e, t, n, info, near);
    expect(nearDetail.p).toBe(0);
    expect(nearDetail.m).toBe(0);
    expect(impactHitTest(e, t, n, info, near)).toBe(true);
    expect(nearDetail.hitBy).toBe("reach");

    const shifted = buildingPartBox({ min: { x: 3, y: 0, z: 0 }, max: { x: 13, y: 18, z: 10 } });
    expect(
      impactHitTest(e, t, n, { kind: "grind", height: 44, power: 0.015 }, shifted),
    ).toBe(true);
  });

  test("reach 与 ellipsoid 分支可区分（p 超出 l 但在 ellipsoid 内）", () => {
    const e = { x: 0, y: 0, z: 0 };
    const params = impactParams(t, n, info);
    const part: PartBox = {
      x: 2 + 4.0,
      y: 9,
      z: 0,
      w: 4,
      d: 4,
      h: 18,
      minY: 0,
      maxY: 18,
      dead: false,
    };
    const detail = impactHitTestDetailed(e, t, n, info, part, true);
    expect(detail.p).toBeCloseTo(4.0, 9);
    expect(detail.m).toBe(0);
    expect(detail.g).toBe(0);
    expect(detail.p > params.l).toBe(true);
    expect(detail.p * detail.p + detail.m * detail.m <= params.l * params.l).toBe(false);
    expect(detail.hit).toBe(true);
    expect(detail.hitBy).toBe("ellipsoid");
    const strictReach = impactHitTestDetailed(e, t, n, info, part, false);
    expect(strictReach.params.s).toBe(true);
    expect(strictReach.hit).toBe(true);
    expect(strictReach.hitBy).toBe("ellipsoid");
    const grown: PartBox = { ...part, x: 2 + 5.5 };
    expect(impactHitTest(e, t, n, info, grown)).toBe(false);
  });

  test("竖向早退 / dead 构件 / 公式逐例验证", () => {
    const e = { x: 0, y: 0, z: 0 };
    const high = buildingPartBox({ min: { x: 0, y: 100, z: 0 }, max: { x: 10, y: 118, z: 10 } });
    expect(impactHitTest(e, t, n, info, high)).toBe(false);
    const dead: PartBox = { ...buildingPartBox({ min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 18, z: 10 } }), dead: true };
    expect(impactHitTest(e, t, n, info, dead)).toBe(false);

    const sample = buildingPartBox({ min: { x: 2, y: 1, z: 3 }, max: { x: 7, y: 9, z: 8 } });
    const detail = impactHitTestDetailed({ x: 0, y: 0, z: 0 }, t, n, info, sample);
    const p = Math.max(0, Math.abs(sample.x - 0) - sample.w * 0.5);
    const m = Math.max(0, Math.abs(sample.z - 0) - sample.d * 0.5);
    const g = Math.max(0, Math.abs(sample.y - 0) - sample.h * 0.5);
    const params = impactParams(t, n, info);
    const reach =
      params.s && sample.minY <= 0 + params.r && p * p + m * m <= params.l * params.l;
    const ell =
      (p * p + m * m) / (t * t) + (g * g) / (n * n) <= 1;
    expect(detail.p).toBe(p);
    expect(detail.m).toBe(m);
    expect(detail.g).toBe(g);
    expect(detail.hit).toBe(reach || ell);
  });
});

describe("L2/L3 碰撞入口只按 impactHitTest 判定（不做 AABB 互撞）", () => {
  function inst(key: string, cx: number, cz: number, x: number, z: number, halfW: number, halfD: number, h: number): GlbInstance {
    return {
      key,
      id: BUILDING_IDS[0],
      cx,
      cz,
      x,
      z,
      aabb: {
        min: { x: x - halfW, y: 0, z: z - halfD },
        max: { x: x + halfW, y: h, z: z + halfD },
      },
    };
  }

  test("巨大娘 AABB 与建筑 AABB 在 x/z 重叠但不满足 impactHitTest → 不摧毁", () => {
    const h = 44;
    const hugeAabb = hugeAabbOf(0, 0, h, null, 0);
    const building = inst("far-overlap", 8, 8, 8, 0, 2, 2, 18);
    const t = 4.6683;
    const n = 12.32;
    const info = { kind: "walk", height: h, power: 0.015 };
    // 宽相位重叠（hugeAabb.max.x≈9.68 >= building.min.x=6），但水平 p=6 超出 impactHitTest
    expect(hugeAabb.max.x >= building.aabb.min.x).toBe(true);
    const hits = checkGlbCollision({
      instances: [building],
      destroyed: new Set<string>(),
      hugeAabb,
      e: { x: 0, y: 0, z: 0 },
      t,
      n,
      info,
    });
    expect(hits.length).toBe(0);
  });

  test("命中建筑返回 hitBy/t/n/info/r/l/p/m/g，已摧毁与邻楼保持", () => {
    const h = 150;
    const t = h * (0.102 + 0.015 * 0.273);
    const n = Math.max(t * 0.9, h * 0.28);
    const info = { kind: "walk", height: h, power: 0.015 };
    const hugeAabb = hugeAabbOf(0, 0, h, null, 0);
    const target = inst("target", 8, 8, 10, 0, 6, 6, 30);
    const neighbor = inst("neighbor", 8, 8, 300, 0, 6, 6, 30);
    const destroyed = new Set<string>();
    const hits = checkGlbCollision({
      instances: [target, neighbor],
      destroyed,
      hugeAabb,
      e: { x: 0, y: 0, z: 0 },
      t,
      n,
      info,
    });
    expect(hits.length).toBe(1);
    expect(hits[0].key).toBe("target");
    expect(["reach", "ellipsoid"]).toContain(hits[0].hitBy);
    expect(hits[0].r).toBeCloseTo(h * 0.43, 9);
    expect(hits[0].l).toBeCloseTo(Math.min(t * 0.79, h * (0.075 + 0.118 * 0.015)), 9);
    expect(hits[0].p).toBeGreaterThanOrEqual(0);
    expect(hits[0].m).toBeGreaterThanOrEqual(0);
    expect(hits[0].g).toBeGreaterThanOrEqual(0);
    destroyed.add("target");
    const after = checkGlbCollision({
      instances: [target, neighbor],
      destroyed,
      hugeAabb,
      e: { x: 0, y: 0, z: 0 },
      t,
      n,
      info,
    });
    expect(after.length).toBe(0);
    expect(destroyed.has("neighbor")).toBe(false);
  });
});
