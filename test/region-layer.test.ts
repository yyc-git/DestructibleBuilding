// bug-files: demos/v3-1-1-demo/src/render/regionLayer.ts demos/v3-1-1-demo/src/core/regionPalette.ts demos/v3-1-1-demo/src/core/levels.ts
// test-change: C2b L4 保留全画 — 固定最坏容量一次写满（256 cells + 16 provinces）；update() 无相机参数；去 LOD/cap/frustum 断言
import * as THREE from "three";
import { LAYOUT_SEED } from "../src/core/layout";
import { LEVEL_SPECS } from "../src/core/levels";
import { PROVINCES_SIDE, PROVINCE_SIZE, REGION_CELL, REGION_CELLS_SIDE } from "../src/core/regionGenLayer";
import { PROVINCE_BORDER_COLOR, REGION_BOUNDARY_COLOR, REGION_KINDS, REGION_PALETTE } from "../src/core/regionPalette";
import {
  AGG_CELL,
  FAR_CELL,
  REGION_BASE_CAP,
  REGION_BOUNDARY_FLOATS,
  REGION_FAR_CAP,
  REGION_FRAME_CAP,
  REGION_PROVINCE_FLOATS,
  RegionLayer,
} from "../src/render/regionLayer";

function meshByName(scene: THREE.Scene, name: string): THREE.InstancedMesh {
  const hit = scene.getObjectByName(name) as THREE.InstancedMesh | undefined;
  expect(hit).toBeDefined();
  return hit as THREE.InstancedMesh;
}

describe("C2b: L4 区域地块层（全画 256 cells + 16 provinces）", () => {
  test("构造即一次写满：rendered=272 / cells=256 / provinces=16 / cache 64+16", () => {
    const scene = new THREE.Scene();
    const layer = new RegionLayer(scene, LAYOUT_SEED, 4);
    const stats = layer.update();
    expect(stats.rendered).toBe(272);
    expect(stats.cells).toBe(256);
    expect(stats.provinces).toBe(16);
    expect(stats.aggregateTiles).toBe(64);
    expect(stats.farBlocks).toBe(16);
    expect(stats.rebuilds).toBe(1);
    expect(Number.isFinite(stats.lastUpdateMs)).toBe(true);
    for (const k of REGION_KINDS) {
      expect(stats.kinds[k]).toBeGreaterThan(0);
      expect(stats.provinceKinds[k]).toBeGreaterThanOrEqual(0);
    }
    const kindSum = REGION_KINDS.reduce((a, k) => a + stats.kinds[k], 0);
    const provSum = REGION_KINDS.reduce((a, k) => a + stats.provinceKinds[k], 0);
    expect(kindSum).toBe(256);
    expect(provSum).toBe(16);
    expect(Object.keys(stats.kinds).sort()).toEqual(["city", "nature", "town"]);
    expect(Object.keys(stats.provinceKinds).sort()).toEqual(["city", "nature", "town"]);
    expect(Object.keys(stats).sort()).toEqual(
      [
        "aggregateTiles",
        "cells",
        "farBlocks",
        "kinds",
        "lastUpdateMs",
        "provinceKinds",
        "provinces",
        "rebuilds",
        "rendered",
      ].sort(),
    );
    layer.dispose();
  });

  test("固定最坏容量：base 256 / frame 1024 / far 16 per kind；boundary 6144 floats(2048) / province 384 floats(128)", () => {
    const scene = new THREE.Scene();
    const layer = new RegionLayer(scene, LAYOUT_SEED, 4);
    expect(REGION_BASE_CAP).toBe(256);
    expect(REGION_FRAME_CAP).toBe(1024);
    expect(REGION_FAR_CAP).toBe(16);
    expect(REGION_BOUNDARY_FLOATS).toBe(6144);
    expect(REGION_PROVINCE_FLOATS).toBe(384);

    let baseTotal = 0;
    let farTotal = 0;
    for (const kind of REGION_KINDS) {
      const base = meshByName(scene, `region-t0-${kind}`);
      const frame = meshByName(scene, `region-frame-${kind}`);
      const far = meshByName(scene, `region-far-${kind}`);
      expect(base.instanceMatrix.count).toBe(256);
      expect(frame.instanceMatrix.count).toBe(1024);
      expect(far.instanceMatrix.count).toBe(16);
      baseTotal += base.count;
      farTotal += far.count;
      expect((base.material as THREE.MeshBasicMaterial).color.getHex()).toBe(REGION_PALETTE[kind].base);
      expect((frame.material as THREE.MeshBasicMaterial).color.getHex()).toBe(REGION_PALETTE[kind].frame);
      expect((far.material as THREE.MeshBasicMaterial).color.getHex()).toBe(REGION_PALETTE[kind].far);
      expect((base.material as THREE.MeshBasicMaterial).map).toBeNull();
      expect((frame.material as THREE.MeshBasicMaterial).map).toBeNull();
    }
    expect(baseTotal).toBe(256);
    expect(farTotal).toBe(16);
    expect(scene.getObjectByName("region-agg-city")).toBeUndefined();

    const boundary = scene.getObjectByName("region-boundary") as THREE.LineSegments;
    const province = scene.getObjectByName("region-province-border") as THREE.LineSegments;
    expect(boundary).toBeDefined();
    expect(province).toBeDefined();
    expect((boundary.material as THREE.LineBasicMaterial).color.getHex()).toBe(REGION_BOUNDARY_COLOR);
    expect((province.material as THREE.LineBasicMaterial).color.getHex()).toBe(PROVINCE_BORDER_COLOR);
    const boundaryAttr = boundary.geometry.getAttribute("position") as THREE.BufferAttribute;
    const provinceAttr = province.geometry.getAttribute("position") as THREE.BufferAttribute;
    expect((boundaryAttr.array as Float32Array).length).toBe(6144);
    expect((provinceAttr.array as Float32Array).length).toBe(384);
    expect(boundary.geometry.drawRange.count).toBe(2048);
    expect(province.geometry.drawRange.count).toBe(128);
    layer.dispose();
  });

  test("解耦与无相机依赖：仅 seed/level 构造；update() 多次调用 rebuilds 不增、stats 不变，无 worldData 建筑节点", () => {
    const scene = new THREE.Scene();
    const layer = new RegionLayer(scene, LAYOUT_SEED, 4);
    const first = layer.update();
    const second = layer.update();
    const third = layer.update();
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(layer.stats().rebuilds).toBe(1);
    expect(first.rebuilds).toBe(1);
    const keys = layer.cacheKeys();
    expect(keys.length).toBe((REGION_CELLS_SIDE / 2) ** 2 + PROVINCES_SIDE ** 2);
    for (const key of keys) {
      expect(key.startsWith(`${LAYOUT_SEED}|L4|`)).toBe(true);
      expect(/^\d+\|L4\|(?:agg|prov):\d+,\d+$/.test(key)).toBe(true);
    }
    expect(AGG_CELL).toBe(REGION_CELL * 2);
    expect(FAR_CELL).toBe(PROVINCE_SIZE);
    expect(scene.children.length).toBe(1);
    expect(scene.children[0].name).toBe("region-layer");
    layer.dispose();
  });

  test("L4 规格与调色板：只两级、无 LOD 字段、三型基色/远景色互异、省界色独立", () => {
    expect(LEVEL_SPECS.length).toBe(2);
    expect(LEVEL_SPECS.map((s) => s.level)).toEqual([3, 4]);
    for (const spec of LEVEL_SPECS) {
      expect(["lod"].join("") in spec).toBe(false);
      expect(spec.voxelBuildings).toBe(false);
      expect("terrainTexSize" in spec).toBe(false);
      expect("terrainTileMeters" in spec).toBe(false);
      expect("terrainAnisotropy" in spec).toBe(false);
      expect("terrainCrossfadeMs" in spec).toBe(false);
    }
    const colors = REGION_KINDS.map((k) => REGION_PALETTE[k].base);
    expect(new Set(colors).size).toBe(3);
    const farColors = REGION_KINDS.map((k) => REGION_PALETTE[k].far);
    expect(new Set(farColors).size).toBe(3);
    expect(PROVINCE_BORDER_COLOR).not.toBe(REGION_BOUNDARY_COLOR);
  });

  test("reset：rebuilds 递增且重新写满全画；越界值断言无 NaN/空", () => {
    const scene = new THREE.Scene();
    const layer = new RegionLayer(scene, LAYOUT_SEED, 4);
    layer.reset();
    const s = layer.update();
    expect(s.rebuilds).toBe(2);
    expect(s.rendered).toBe(272);
    expect(s.cells).toBe(256);
    expect(s.provinces).toBe(16);
    for (const v of [s.rendered, s.cells, s.provinces, s.aggregateTiles, s.farBlocks, s.lastUpdateMs]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    layer.dispose();
  });
});
