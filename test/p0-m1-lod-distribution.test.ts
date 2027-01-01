// bug-files: demos/v3-1-1-demo/src/core/lodPlan.ts demos/v3-1-1-demo/src/render/lodEngine.ts
// test-change: B2 TASK R8-B — 运行时停用 960k 降档（仅 perfTriBudget 显式启用），分布快照重定基线为按距离 desired；预算断言迁 perf 模式
// P0 M1 复现测试：真实世界索引纯相机单焦点快照 / 无 cap 11 档分布。
import * as fs from "node:fs";
import * as path from "node:path";
import { LAYOUT_SEED } from "../src/core/layout";
import { BLOCK_FOOTPRINT, FLOOR_H } from "../src/gen/layout";
import {
  L3_LOD_BANDS,
  L3_LOD_OFF,
  L3_LOD_NONE,
  L3_LOD_SELECT_TRI_BUDGET,
  L3LodIndex,
  areaSideOf,
  createLodSelectionOut,
  tierForDistance,
} from "../src/core/lodPlan";

const FOCUS_X = 0;
const FOCUS_Z = 0;
const CAMERA_PLANAR_X = 0;
const CAMERA_PLANAR_Z = 803;

function euclid(x: number, z: number, cx: number, cz: number): number {
  return Math.hypot(x - cx, z - cz);
}

function buildSnapshot(focusX: number, focusZ: number, perfTriBudget?: number) {
  const idx = new L3LodIndex();
  idx.syncReach(focusX, focusZ);
  const out = createLodSelectionOut();
  if (perfTriBudget === undefined) {
    idx.plan(focusX, focusZ, null, out, false, null);
  } else {
    idx.plan(focusX, focusZ, null, out, false, null, perfTriBudget);
  }

  const desiredByTier = new Array(L3_LOD_BANDS.length + 1).fill(0);
  let runtimeMismatch = 0;

  const bucketOf = (d: number): string => {
    for (let t = 0; t < L3_LOD_BANDS.length; t += 1) {
      if (d <= L3_LOD_BANDS[t].radiusM) return `band${t}`;
    }
    return "off";
  };

  const assignedByTier = new Array(L3_LOD_BANDS.length + 1).fill(0);
  let chebLtEuclid = 0;
  let selectedTotal = 0;
  const nearR0 = { count: 0, assignedByTier: new Array(L3_LOD_BANDS.length + 1).fill(0) };
  const near320 = { count: 0, assignedByTier: new Array(L3_LOD_BANDS.length + 1).fill(0) };
  const candidateByBand: Record<string, number> = {};
  const assignedByBand: Record<string, number[]> = {};
  for (let i = 0; i < idx.count; i += 1) {
    const x = idx.pos[2 * i];
    const z = idx.pos[2 * i + 1];
    const d = euclid(x, z, focusX, focusZ);
    const cheb = Math.max(Math.abs(x - focusX), Math.abs(z - focusZ));
    if (cheb < d - 1e-6) chebLtEuclid += 1;
    const bucket = bucketOf(d);
    candidateByBand[bucket] = (candidateByBand[bucket] ?? 0) + 1;
    assignedByBand[bucket] = assignedByBand[bucket] ?? new Array(L3_LOD_BANDS.length + 1).fill(0);
    const assigned = idx.tier[i];
    const fl = Math.max(1, Number(idx.floors[i] ?? 1));
    const side = areaSideOf(BLOCK_FOOTPRINT, (fl + 1) * FLOOR_H, BLOCK_FOOTPRINT);
    const desired = tierForDistance(d, L3_LOD_NONE, L3_LOD_BANDS, side);
    desiredByTier[desired] += 1;
    if (desired !== assigned) runtimeMismatch += 1;
    assignedByBand[bucket][assigned] += 1;
    assignedByTier[assigned] += 1;
    if ((idx.selectedMask[i] & 1) !== 0) selectedTotal += 1;
    if (d <= L3_LOD_BANDS[0].radiusM) {
      nearR0.count += 1;
      nearR0.assignedByTier[assigned] += 1;
    }
    if (d <= 320) {
      near320.count += 1;
      near320.assignedByTier[assigned] += 1;
    }
  }

  return {
    seed: LAYOUT_SEED,
    focus: { focusX, focusZ },
    candidateCount: idx.count,
    selectedTotal,
    selectedByTier: Array.from(out.selectedByTier),
    triUsedByTier: Array.from(out.triUsedByTier),
    assignedByTier,
    desiredByTier,
    runtimeMismatch,
    candidateByBand,
    assignedByBand,
    nearR0,
    near320,
    chebLtEuclid,
    cells: { count: idx.cellCount, sideX: idx.cellSideX, sideZ: idx.cellSideZ },
  };
}

describe("P0 M1 LOD 分档分布（真实世界索引，纯距离分支单焦点，R1 5 档，运行时无降档）", () => {
  const origin = buildSnapshot(FOCUS_X, FOCUS_Z);
  const camera = buildSnapshot(CAMERA_PLANAR_X, CAMERA_PLANAR_Z);

  test("诊断快照落盘（out/p0-m1-lod-logic-summary.json）", () => {
    const outDir = path.join(__dirname, "..", "out");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, "p0-m1-lod-logic-summary.json"),
      JSON.stringify({ origin, camera }, null, 2),
      "utf8",
    );
    console.log("[p0-m1] origin summary=" + JSON.stringify(origin));
    console.log("[p0-m1] camera summary=" + JSON.stringify(camera));
    expect(origin.candidateCount).toBeGreaterThan(0);
    expect(camera.candidateCount).toBeGreaterThan(0);
  });

  test("R1-A origin(0,0)：5 档 + 运行时无降档（按距离 desired 基线）", () => {
    expect(origin.candidateCount).toBe(4384);
    expect(origin.cells).toEqual({ count: 1296, sideX: 36, sideZ: 36 });
    expect(origin.selectedTotal).toBe(1066);
    expect(origin.selectedByTier).toEqual([17, 47, 189, 418, 395]);
    expect(origin.triUsedByTier).toEqual([352658, 444496, 1065627, 2016179, 4740]);
    expect(origin.selectedByTier.reduce((a, b) => a + b, 0)).toBe(origin.selectedTotal);
    expect(origin.runtimeMismatch).toBe(0);
    expect(origin.assignedByTier).toEqual([17, 47, 189, 418, 395, 3318]);
    expect(origin.nearR0).toEqual({
      count: 17,
      assignedByTier: [14, 3, 0, 0, 0, 0],
    });
    expect(origin.near320).toEqual({
      count: 79,
      assignedByTier: [17, 44, 18, 0, 0, 0],
    });
  });

  test("R1-A 默认机位 focus(0,803)：5 档 + 运行时无降档（按距离 desired 基线）", () => {
    expect(camera.candidateCount).toBe(4384);
    expect(camera.cells).toEqual({ count: 1296, sideX: 36, sideZ: 36 });
    expect(camera.selectedTotal).toBe(1156);
    expect(camera.selectedByTier).toEqual([31, 95, 246, 431, 353]);
    expect(camera.triUsedByTier).toEqual([603964, 930436, 1340926, 1926569, 4236]);
    expect(camera.selectedByTier.reduce((a, b) => a + b, 0)).toBe(camera.selectedTotal);
    expect(camera.runtimeMismatch).toBe(0);
    expect(camera.assignedByTier).toEqual([31, 95, 246, 431, 353, 3228]);
    expect(camera.nearR0).toEqual({
      count: 35,
      assignedByTier: [28, 7, 0, 0, 0, 0],
    });
    expect(camera.near320).toEqual({
      count: 143,
      assignedByTier: [31, 87, 25, 0, 0, 0],
    });
  });

  test("运行时无降档：assigned 等于按距离 desired（0 mismatch，无 cap）", () => {
    for (const snap of [origin, camera]) {
      expect(snap.runtimeMismatch).toBe(0);
      expect(snap.assignedByTier).toEqual(snap.desiredByTier);
      expect(snap.assignedByTier[L3_LOD_OFF]).toBeLessThanOrEqual(snap.candidateByBand.off);
      expect(tierForDistance(L3_LOD_BANDS[0].radiusM, -1)).toBe(0);
    }
  });

  test("perf 模式：显式传 perfTriBudget=960k 仍降档且 ΣtriUsed<=预算", () => {
    const perf = buildSnapshot(FOCUS_X, FOCUS_Z, L3_LOD_SELECT_TRI_BUDGET);
    expect(perf.runtimeMismatch).toBeGreaterThan(0);
    expect(perf.selectedTotal).toBeLessThan(origin.selectedTotal);
    expect(perf.triUsedByTier.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(L3_LOD_SELECT_TRI_BUDGET);
  });
});
