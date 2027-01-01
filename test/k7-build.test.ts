// bug-files: demos/v3-1-1-demo/src/render/k7Build.ts
// test-change: TASK B2 — 原 l3-split-core 仅保留自研 packBatchMesh 身份 hash 用例；oracle split 用例外迁到独立 oracle suite
import * as THREE from "three";
import { packBatchMesh } from "../src/render/k7Build";

describe("k7Build 自研批打包", () => {
  test("packBatchMesh 身份 hash：同 count 替换 1 个 item（id 变、dead 数不变）必须重写新矩阵", () => {
    const m0 = new THREE.Matrix4().makeTranslation(1, 0, 0);
    const m1 = new THREE.Matrix4().makeTranslation(2, 0, 0);
    const item0 = { i: 0, m: m0, c: new THREE.Color(0xffffff) };
    const item1 = { i: 1, m: m1, c: new THREE.Color(0xffffff) };
    const city: any = {
      batches: { wall: { type: "wall", items: [item0, item1] } },
      mats: { wall: new THREE.MeshBasicMaterial() },
    };
    const group = { add: () => undefined };
    const first = packBatchMesh(city, group, "wall", new Set(), null);
    expect(first).not.toBeNull();
    const mesh = first!.mesh;
    expect(mesh.count).toBe(2);
    expect(city.batches.wall.__packedCount).toBe(2);
    const readSlot = (idx: number): number[] => {
      const out = new THREE.Matrix4();
      mesh.getMatrixAt(idx, out);
      return Array.from(out.elements);
    };
    expect(readSlot(0)).toEqual(Array.from(m0.elements));

    // 同 count、dead 数不变（2→2），仅替换第 1 个 item 的身份与矩阵
    const m0New = new THREE.Matrix4().makeTranslation(99, 5, -7);
    const item0New = { i: 0, m: m0New, c: new THREE.Color(0xffffff) };
    city.batches.wall.items = [item0New, item1];
    const second = packBatchMesh(city, group, "wall", new Set(), null);
    expect(second).not.toBeNull();
    expect(second!.mesh).toBe(mesh);
    expect(mesh.count).toBe(2);
    for (const idx of [0, 1]) {
      const got = readSlot(idx);
      const want = Array.from((idx === 0 ? m0New : m1).elements);
      for (let k = 0; k < 16; k += 1) expect(got[k]).toBeCloseTo(want[k], 5);
    }
    expect(mesh.instanceMatrix.version).toBeGreaterThan(0);
  }, 60000);
});
