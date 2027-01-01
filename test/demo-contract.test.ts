// bug-files: demos/v3-1-1-demo/src/core/levels.ts, demos/v3-1-1-demo/src/core/footstep.ts, demos/v3-1-1-demo/src/core/k7Destroy.ts, demos/v3-1-1-demo/src/core/asyncLoadGuard.ts
// test-change: C1 review fix + C2b 单上下文静态断言（r159 单 WebGLRenderer / 无 vendor view / 阴影关 / 隐藏 DOM 清理）
import fs from "node:fs";
import path from "node:path";
import {
  idleTransition,
  requestLevel,
  requestZoom,
  completeTransition,
  runLevelTransition,
  rollbackTransition,
  zoomStateOf,
  hugeScaleOf,
  LEVEL_SPECS,
  specOf,
  levelMetaOf,
} from "../src/core/levels";
import {
  normalizeDirection,
  normalizeAdvanceSeconds,
  normalizeWalkSteps,
  buildHit,
} from "../src/core/footstep";
import { damageStats, k7BlockDone, stubBlock } from "../src/core/k7Destroy";
import { runGuardedAsyncLoad } from "../src/core/asyncLoadGuard";

describe("__demo 契约纯逻辑：fail-closed 归一化 / transition / reset", () => {
  test("级别切换两段式状态机与过渡中拒绝", () => {
    let t = idleTransition(3);
    expect(t).toEqual({ level: 3, transitioning: false, pending: null });
    const z1 = requestZoom(t, 1);
    expect(z1.switched).toBe(true);
    t = z1.transition;
    expect(t).toEqual({ level: 3, transitioning: true, pending: 4 });
    const dup = requestZoom(t, 1);
    expect(dup.switched).toBe(false);
    expect(dup.transition).toBe(t);
    const lvl = requestLevel(t, 3);
    expect(lvl.switched).toBe(false);
    t = completeTransition(t);
    expect(t).toEqual({ level: 4, transitioning: false, pending: null });
    expect(zoomStateOf(t.level).worldSize).toBe(98304);
    expect(hugeScaleOf(t.level).h).toBe(1200);

    let t2 = idleTransition(3);
    expect(requestZoom(t2, -1).switched).toBe(false);
    expect(requestLevel(t2, 3).switched).toBe(false);
    expect(requestLevel(t2, 1).switched).toBe(false);
    expect(requestLevel(t2, 2).switched).toBe(false);
    expect(requestLevel(t2, 5).switched).toBe(false);
    const s2 = requestLevel(t2, 4);
    expect(s2.switched).toBe(true);
    expect(completeTransition(s2.transition).level).toBe(4);
  });

  test("输入/推进秒数/步数归一化（非法值 fail-safe）", () => {
    expect(normalizeDirection(undefined)).toEqual({ x: 0, z: 0 });
    expect(normalizeDirection({ direction: null })).toEqual({ x: 0, z: 0 });
    expect(normalizeDirection({ direction: { x: Number.NaN, z: 5 } })).toEqual({ x: 0, z: 1 });
    expect(normalizeAdvanceSeconds(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeAdvanceSeconds(0)).toBe(0);
    expect(normalizeAdvanceSeconds(10)).toBe(10);
    expect(normalizeAdvanceSeconds(10.5)).toBe(10);
    expect(normalizeWalkSteps(-3)).toBe(1);
    expect(normalizeWalkSteps(50)).toBe(50);
    expect(normalizeWalkSteps(51)).toBe(50);
    expect(normalizeWalkSteps(Number.NaN)).toBe(1);
  });

  test("k7BlockDone：仅 failed===0 且无 pending 才算整栋塌落完成", () => {
    const block = { failed: 0, parts: [{ dead: true, kind: "wall" }] };
    expect(k7BlockDone(block, [])).toBe(true);
    expect(k7BlockDone({ failed: 1, parts: [{ dead: true, kind: "wall" }] }, [])).toBe(false);
    expect(k7BlockDone({ failed: Number.POSITIVE_INFINITY, parts: [{ dead: true, kind: "wall" }] }, [])).toBe(false);
    expect(k7BlockDone(block, [{ b: block, after: 0.165 }])).toBe(false);
  });

  test("buildHit 对非法/缺省 shoeShape 仍保持非 null 第 8 参对象", () => {
    const hit = buildHit({
      center: { x: 0, y: 99, z: 0 },
      yaw: 0,
      h: 44,
      kind: "walk",
      power: 0.015,
    });
    expect(hit.center.y).toBe(0);
    expect(hit.stampArgs[7]).not.toBeNull();
    expect(hit.stampArgs.length).toBe(8);
    const grind = buildHit({
      center: { x: 0, y: 0, z: 0 },
      yaw: 0,
      h: 44,
      kind: "grind",
      power: 0.015,
      shoeShape: { x: 0, z: 0, width: 1, length: 2, yaw: 0, rows: [], pressure: null },
    });
    expect(grind.stampArgs[7]).toBeNull();
  });

  test("runLevelTransition recover: reject rollback + retry success clears error", async () => {
    let t = idleTransition(3);
    const z = requestZoom(t, 1);
    t = z.transition;
    const failed = await runLevelTransition(t, async () => { throw new Error("load boom"); });
    expect(failed.applied).toBe(false);
    expect(failed.error).toContain("load boom");
    expect(failed.transition).toEqual(rollbackTransition(t));
    expect(failed.transition).toEqual({ level: 3, transitioning: false, pending: null });
    const retryReq = requestZoom(failed.transition, 1);
    expect(retryReq.switched).toBe(true);
    const retried = await runLevelTransition(retryReq.transition, async () => true);
    expect(retried.applied).toBe(true);
    expect(retried.error).toBeNull();
    expect(completeTransition(retried.transition)).toEqual({ level: 4, transitioning: false, pending: null });
    const okRes = await runLevelTransition(t, async () => true);
    expect(okRes.applied).toBe(true);
    expect(okRes.error).toBeNull();
    expect(okRes.transition.transitioning).toBe(true);
    const noop = await runLevelTransition(t, async () => false);
    expect(noop.applied).toBe(false);
    expect(noop.error).toBeNull();
    expect(noop.transition).toBe(t);
  });

  test("runGuardedAsyncLoad: await 后 stale 时 dispose 过期层且不应用；非 stale 正常返回", async () => {
    let stale = false;
    const disposed: string[] = [];
    let resolveLoad!: (value: string) => void;
    const pending = runGuardedAsyncLoad({
      load: () => new Promise<string>((resolve) => { resolveLoad = resolve; }),
      isStale: () => stale,
      dispose: (value) => disposed.push(value),
    });
    stale = true;
    resolveLoad("stale-layer");
    expect(await pending).toEqual({ stale: true, value: null });
    expect(disposed).toEqual(["stale-layer"]);
    const ok = await runGuardedAsyncLoad({
      load: async () => "fresh-layer",
      isStale: () => false,
      dispose: (value) => disposed.push(value),
    });
    expect(ok).toEqual({ stale: false, value: "fresh-layer" });
    expect(disposed).toEqual(["stale-layer"]);
  });

  test("arch v2 D + C2b: 只 L3/L4 + L4 去 LOD 字段 + voxel 插槽 + terrain 字段下线", () => {
    expect(LEVEL_SPECS.map((s) => s.level)).toEqual([3, 4]);
    const l4 = specOf(4);
    expect(l4.regionNode).toBe("region");
    expect(["lod"].join("") in l4).toBe(false);
    expect(["lod", "Tier"].join("") in l4).toBe(false);
    expect(["fragment", "Lod"].join("") in l4).toBe(false);
    expect(["decor", "Lod", "Distance"].join("") in l4).toBe(false);
    for (const spec of LEVEL_SPECS) {
      expect(spec.voxelBuildings).toBe(false);
      expect("terrainTexSize" in spec).toBe(false);
      expect("terrainTileMeters" in spec).toBe(false);
      expect("terrainAnisotropy" in spec).toBe(false);
      expect("terrainCrossfadeMs" in spec).toBe(false);
    }
    for (const m of LEVEL_SPECS.map(levelMetaOf)) {
      expect(m.voxelBuildings).toBe(false);
      expect("terrainTexSize" in m).toBe(false);
      expect("terrainTileMeters" in m).toBe(false);
      expect("terrainAnisotropy" in m).toBe(false);
      expect("terrainCrossfadeMs" in m).toBe(false);
    }
  });

  test("C2b 单上下文：main.ts 单 WebGLRenderer/单 render/scene+camera/阴影关/无 vendor view；index.html 隐藏 DOM 已删", () => {
    const demoRoot = path.resolve(__dirname, "..");
    const main = fs.readFileSync(path.join(demoRoot, "src", "main.ts"), "utf8");
    const html = fs.readFileSync(path.join(demoRoot, "index.html"), "utf8");
    expect(main.split("new THREE.WebGLRenderer").length - 1).toBe(1);
    expect(main.split("renderer.render(scene, camera)").length - 1).toBe(1);
    for (const token of [
      "overlayRenderer",
      "overlayScene",
      "overlayCanvas",
      "__OVERLAY_SCENE__",
      "__ARENA_VIEW__",
      "vendorCamera",
      "syncVendorCamera",
      "lodKeyInfo",
      "lodLedgerRevision",
    ]) {
      expect(main).not.toContain(token);
    }
    expect(main).toContain("shadowMap.enabled = false");
    expect(main).not.toMatch(/shadowMap\.enabled\s*=\s*(true|!lowfx)/);
    expect(/shadowMap\.enabled\s*=\s*false/.test(main)).toBe(true);
    expect(html).not.toContain('id="radar"');
    expect(html).not.toContain("overlay-view");
    expect(html).not.toContain('id="help" hidden');
    expect(html).toContain('<span id="help">');
    expect(html).not.toMatch(/id="(home|news|fullScreen|weather|hour|giant|tiny|audio|settings|conduct|character|tinyCharacter|close|multi|veil|squadToggle)"/);
    expect(html).toContain('id="wheel"');
  });
});
