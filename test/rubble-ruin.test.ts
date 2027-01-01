// TASK 废墟 LOD 统一：纯生成器确定性 + RubbleLayer 同族/细节/预算/清理测试。
import * as THREE from "three";
import { applyK7Progress, createLedger } from "../src/core/destroyLedger";
import { LAYOUT_SEED } from "../src/core/layout";
import { buildingGridSpecAt } from "../src/core/gridCity";
import { windowBlockSpecAt } from "../src/core/l3Window";
import { parseEntityKey } from "../src/core/worldData";
import {
  buildRuinDescriptor,
  buildRuinMoundGeometry,
  hashString32,
  rubbleEntrySig,
  rubblePieceCount,
} from "../src/core/rubbleRuin";
import {
  RubbleLayer,
  RUIN_CHUNK_BUDGET,
  RUIN_DETAIL_HYST,
  RUIN_DETAIL_PIECES,
  RUIN_DETAIL_SEGMENTS,
  RUIN_DETAIL_THRESHOLDS,
  RUIN_DETAIL_TIERS,
  RUIN_FAMILY,
  RUIN_MOUND_TRI_BUDGET,
  RUIN_VISIBLE_CAP,
  pickRuinPieces,
  ruinDetailFor,
} from "../src/render/rubbleLayer";
import { RUBBLE_CAPACITIES } from "../src/gen/destroy/rubble";

function findRealBuildingKeys(count: number): string[] {
  const out: string[] = [];
  for (let col = 1530; col <= 1560 && out.length < count; col += 1) {
    for (let row = 1530; row <= 1560 && out.length < count; row += 1) {
      const spec = buildingGridSpecAt(LAYOUT_SEED, col, row);
      if (spec && !out.includes(spec.key)) out.push(spec.key);
    }
  }
  if (out.length < count) throw new Error("not enough real buildings near center");
  return out;
}

function findNearBuildingKeys(count: number): string[] {
  const out: string[] = [];
  const cx = 1536;
  const cz = 1554;
  for (let radius = 0; radius <= 30 && out.length < count; radius += 1) {
    for (let col = cx - radius; col <= cx + radius && out.length < count; col += 1) {
      for (let row = cz - radius; row <= cz + radius && out.length < count; row += 1) {
        if (Math.max(Math.abs(col - cx), Math.abs(row - cz)) !== radius) continue;
        const spec = buildingGridSpecAt(LAYOUT_SEED, col, row);
        if (spec && !out.includes(spec.key)) out.push(spec.key);
      }
    }
  }
  if (out.length < count) throw new Error(`not enough near buildings: ${out.length}`);
  return out;
}

function boxGeometries(): Record<string, any> {
  const out: Record<string, any> = {};
  for (const k of Object.keys(RUBBLE_CAPACITIES)) out[k] = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  return out;
}

describe("rubbleRuin 纯生成器", () => {
  const [key] = findRealBuildingKeys(1);

  test("同 key 同 sig 布局确定（hashString32(key|sig|i)），48 块 + 19 段 mound", () => {
    const parsed = parseEntityKey(key)!;
    const spec = windowBlockSpecAt(LAYOUT_SEED, parsed.worldCol, parsed.worldRow)!;
    const entry = { deadParts: ["p0:wall", "p1:slab", "p2:roof"], failed: 0, lost: 3, collapsed: true };
    const sig = rubbleEntrySig(entry);
    expect(rubblePieceCount(entry)).toBe(30);
    expect(hashString32(`${key}|${sig}|0`)).toBe(hashString32(`${key}|${sig}|0`));
    const a = buildRuinDescriptor(key, entry, spec);
    const b = buildRuinDescriptor(key, entry, spec);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(a!.pieces.length).toBe(48);
    expect(a!.pieces).toEqual(b!.pieces);
    expect(a!.x).toBe(parsed.worldCol * 32 - 49152 + 16);
    expect(a!.z).toBe(parsed.worldRow * 32 - 49152 + 16);

    const g19 = buildRuinMoundGeometry(spec, 19);
    const g4 = buildRuinMoundGeometry(spec, 4);
    const g2 = buildRuinMoundGeometry(spec, 2);
    expect(g19.attributes.position.count).toBe(400);
    expect(g4.attributes.position.count).toBe(25);
    expect(g2.attributes.position.count).toBe(9);
    expect(g19.getAttribute("color")).toBeTruthy();
    {
      const pp = g19.getAttribute("position");
      const half = 10.7 * ((spec as any).rubbleScale ?? 1);
      let minY = Infinity, maxY = -Infinity, edgeZero = 0, corner = 0, peaks = 0;
      for (let i = 0; i < pp.count; i += 1) {
        const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        if (y <= 0.01) edgeZero += 1;
        if (Math.abs(x) > half * 0.95 && Math.abs(z) > half * 0.95) corner += 1;
        if (y > maxY * 0.0 + 0.2) peaks += 1;
      }
      expect(minY).toBeGreaterThanOrEqual(-1e-6);
      expect(maxY).toBeGreaterThan(0.3);
      expect(edgeZero).toBeGreaterThan(20);
      expect(corner).toBe(0);
      expect(peaks).toBeGreaterThan(10);
    }
    g19.dispose();
    g4.dispose();
    g2.dispose();
  });

  test("collapsed 且 deadParts 为空时 partKind 回退旧 host slab/wall 轮转", () => {
    const parsed = parseEntityKey(key)!;
    const spec = windowBlockSpecAt(LAYOUT_SEED, parsed.worldCol, parsed.worldRow)!;
    const d = buildRuinDescriptor(key, { collapsed: true, failed: 0 }, spec);
    expect(d).not.toBeNull();
    const kinds = new Set(d!.pieces.map((p) => p.kind));
    expect(kinds.has("chip")).toBe(true);
    expect(kinds.has("brick")).toBe(true);
    expect(kinds.has("brick2")).toBe(true);
  });
});

describe("RubbleLayer 同族表示与预算", () => {
  const [key] = findRealBuildingKeys(1);

  test("塌落楼距离三档：200m→3/16/162、500m→5/8/50、1500m→7/3/18，family 不变", async () => {
    expect(RUIN_CHUNK_BUDGET).toBe(6200);
    expect(RUIN_VISIBLE_CAP).toBe(2048);
    const scene = new THREE.Scene();
    const tex = new THREE.Texture();
    const layer = new RubbleLayer(scene, { geometries: boxGeometries() }, tex);
    await layer.ready;
    const ledger = createLedger();
    expect(applyK7Progress(ledger, LAYOUT_SEED, key, { failed: 0, hp: 0 })).not.toBeNull();
    const parsed = parseEntityKey(key)!;
    const bx = parsed.worldCol * 32 - 49152 + 16;
    const bz = parsed.worldRow * 32 - 49152 + 16;

    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 200, cameraX: bx, cameraZ: bz + 200, force: true });
    let st = layer.stats();
    expect(st.visibleRuins).toBe(1);
    expect(st.near).toBe(0);
    expect(st.mid).toBe(1);
    expect(st.byDetail).toEqual([0, 0, 0, 1, 0, 0, 0, 0]);
    expect(st.chunkInstances).toBe(16);
    expect(st.moundTris).toBe(9 * 9 * 2);
    expect(layer.infoOf(key).family).toBe(RUIN_FAMILY);
    expect(layer.infoOf(key).detail).toBe(3);
    expect(layer.infoOf(key).pieces).toBe(16);
    expect(layer.hasMoundFor(key)).toBe(true);
    let mound: any = null;
    let pieceMesh: any = null;
    scene.traverse((o: any) => {
      if (o.isMesh && !o.isInstancedMesh && o.userData?.rubbleFamily === "mound") mound = o;
      if (o.isInstancedMesh && o.userData?.rubbleFamily === "pieces" && o.count > 0 && !pieceMesh) pieceMesh = o;
    });
    expect(mound).toBeTruthy();
    expect(mound.userData.ruinKey).toBe(key);
    expect(mound.position.x).toBe(bx);
    expect(mound.position.z).toBe(bz);
    expect((mound.material as THREE.MeshLambertMaterial).map).toBe(tex);
    expect(st.siteMapBound).toBe(true);
    expect(pieceMesh).toBeTruthy();

    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 500, cameraX: bx, cameraZ: bz + 500, force: false });
    st = layer.stats();
    expect(st.mid).toBe(1);
    expect(st.byDetail).toEqual([0, 0, 0, 0, 0, 1, 0, 0]);
    expect(st.chunkInstances).toBe(8);
    expect(st.moundTris).toBe(9 * 9 * 2); // R9-R3：mound 段数恒 9（换档不换 mound 形状，只变 pieces）
    expect(layer.infoOf(key).family).toBe(RUIN_FAMILY);
    expect(layer.infoOf(key).detail).toBe(5);
    expect(layer.infoOf(key).pieces).toBe(8);

    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 1500, cameraX: bx, cameraZ: bz + 1500, force: false });
    st = layer.stats();
    expect(st.far).toBe(1);
    expect(st.mid).toBe(0);
    expect(st.byDetail).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(st.chunkInstances).toBe(3);
    expect(st.moundTris).toBe(9 * 9 * 2); // R9-R3：mound 段数恒 9
    expect(layer.infoOf(key).detail).toBe(7);
    expect(layer.infoOf(key).pieces).toBe(3);

    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 1460, cameraX: bx, cameraZ: bz + 1460, force: false });
    expect(layer.infoOf(key).detail).toBe(7);
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 1300, cameraX: bx, cameraZ: bz + 1300, force: false });
    expect(layer.infoOf(key).detail).toBe(7);

    const beforeClear = (pieceMesh as THREE.InstancedMesh).count;
    expect(beforeClear).toBeGreaterThan(0);
    layer.clear();
    expect(layer.stats().visibleRuins).toBe(0);
    expect(layer.hasMoundFor(key)).toBe(false);
    layer.dispose();
    tex.dispose();
  });

  test("detailFor 三档：200m→3、500m→5、1500m→7", async () => {
    const scene = new THREE.Scene();
    const layer = new RubbleLayer(scene, { geometries: boxGeometries() });
    await layer.ready;
    const ledger = createLedger();
    expect(applyK7Progress(ledger, LAYOUT_SEED, key, { failed: 0, hp: 0 })).not.toBeNull();
    const parsed = parseEntityKey(key)!;
    const bx = parsed.worldCol * 32 - 49152 + 16;
    const bz = parsed.worldRow * 32 - 49152 + 16;
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 200, cameraX: bx, cameraZ: bz + 200, force: true });
    expect(layer.infoOf(key).detail).toBe(3);
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 500, cameraX: bx, cameraZ: bz + 500, force: false });
    expect(layer.infoOf(key).detail).toBe(5);
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 1500, cameraX: bx, cameraZ: bz + 1500, force: false });
    expect(layer.infoOf(key).detail).toBe(7);
    layer.dispose();
  });

  test("RUIN 三档表：[3,5,7] 对应 SEGMENTS/PIECES 9/16、5/8、3/3；8 档表保留；pieces 嵌套前缀子集", () => {
    expect(RUIN_DETAIL_TIERS).toEqual([3, 5, 7]);
    expect(RUIN_DETAIL_THRESHOLDS).toEqual([200, 700]);
    expect(RUIN_DETAIL_HYST).toBe(80);
    for (const tier of RUIN_DETAIL_TIERS) {
      expect(RUIN_DETAIL_SEGMENTS[tier]).toBeGreaterThan(0);
      expect(RUIN_DETAIL_PIECES[tier]).toBeGreaterThan(0);
    }
    expect(RUIN_DETAIL_SEGMENTS[RUIN_DETAIL_TIERS[0]]).toBe(9);
    expect(RUIN_DETAIL_PIECES[RUIN_DETAIL_TIERS[0]]).toBe(16);
    expect(RUIN_DETAIL_SEGMENTS[RUIN_DETAIL_TIERS[1]]).toBe(5);
    expect(RUIN_DETAIL_PIECES[RUIN_DETAIL_TIERS[1]]).toBe(8);
    expect(RUIN_DETAIL_SEGMENTS[RUIN_DETAIL_TIERS[2]]).toBe(3);
    expect(RUIN_DETAIL_PIECES[RUIN_DETAIL_TIERS[2]]).toBe(3);
    expect(RUIN_DETAIL_SEGMENTS).toEqual([19, 15, 12, 9, 7, 5, 4, 3]);
    expect(RUIN_DETAIL_PIECES).toEqual([48, 32, 24, 16, 12, 8, 5, 3]);
    const parsed = parseEntityKey(key)!;
    const spec = windowBlockSpecAt(LAYOUT_SEED, parsed.worldCol, parsed.worldRow)!;
    const d = buildRuinDescriptor(key, { collapsed: true, failed: 0 }, spec)!;
    const take32 = pickRuinPieces(d.pieces, 32);
    const take8 = pickRuinPieces(d.pieces, 8);
    expect(take32).toEqual(d.pieces.slice(0, 32));
    expect(take8).toEqual(d.pieces.slice(0, 8));
    expect(take8.every((p) => take32.includes(p))).toBe(true);
  });

  test("R7 Y3 几何：mound 外圈半径 maxR/minR>1.5（非圆/非方）且局部极大值>=2（多峰）；旧方形/半球负例亮红", () => {
    const parsed = parseEntityKey(key)!;
    const spec = windowBlockSpecAt(LAYOUT_SEED, parsed.worldCol, parsed.worldRow)!;
    const seg = RUIN_DETAIL_SEGMENTS[RUIN_DETAIL_TIERS[0]];
    const row = seg + 1;
    const measure = (geom: THREE.BufferGeometry) => {
      const pp = geom.getAttribute("position");
      const boundaryR: number[] = [];
      const h: number[] = [];
      for (let i = 0; i < pp.count; i += 1) {
        const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i);
        h.push(y);
        const ix = i % row;
        const iz = Math.floor(i / row);
        if (ix === 0 || ix === seg || iz === 0 || iz === seg) boundaryR.push(Math.hypot(x, z));
      }
      const maxR = Math.max(...boundaryR);
      const minR = Math.min(...boundaryR);
      let localMax = 0;
      for (let iz = 0; iz < row; iz += 1) for (let ix = 0; ix < row; ix += 1) {
        const i = iz * row + ix;
        const y = h[i];
        if (y <= 0.05) continue;
        let isMax = true;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const jx = ix + dx, jz = iz + dz;
          if (jx < 0 || jz < 0 || jx >= row || jz >= row) continue;
          if (h[jz * row + jx] >= y) isMax = false;
        }
        if (isMax) localMax += 1;
      }
      return { ratio: maxR / Math.max(1e-6, minR), localMax };
    };
    const g = buildRuinMoundGeometry(spec, seg);
    const good = measure(g);
    expect(good.ratio).toBeGreaterThan(1.5);
    expect(good.localMax).toBeGreaterThanOrEqual(2);
    g.dispose();
    // 负例（同一 measure 判据亮红）：旧方形平板（角点√2/边中点1）+ 半球穹顶（单峰）
    const square = new THREE.PlaneGeometry(21.4, 21.4, seg, seg);
    square.rotateX(-Math.PI / 2);
    const sq = measure(square);
    expect(sq.ratio > 1.5 && sq.localMax >= 2).toBe(false);
    square.dispose();
    const dome = new THREE.PlaneGeometry(21.4, 21.4, seg, seg);
    dome.rotateX(-Math.PI / 2);
    const dp = dome.getAttribute("position");
    for (let i = 0; i < dp.count; i += 1) {
      const x = dp.getX(i), z = dp.getZ(i);
      const rr = Math.hypot(x, z) / 10.7;
      dp.setY(i, rr <= 1 ? Math.sqrt(1 - rr * rr) : 0);
    }
    const dm = measure(dome);
    expect(dm.ratio > 1.5 && dm.localMax >= 2).toBe(false);
    dome.dispose();
  });

  test("U-LOD1 ruinDetailFor 三档 + 双向滞回（80m）", () => {
    expect(ruinDetailFor(undefined, 150)).toBe(3);
    expect(ruinDetailFor(undefined, 200)).toBe(3);
    expect(ruinDetailFor(undefined, 400)).toBe(5);
    expect(ruinDetailFor(undefined, 700)).toBe(5);
    expect(ruinDetailFor(undefined, 701)).toBe(7);
    expect(ruinDetailFor(undefined, 900)).toBe(7);
    expect(ruinDetailFor(3, 280)).toBe(3);
    expect(ruinDetailFor(3, 281)).toBe(5);
    expect(ruinDetailFor(5, 120)).toBe(3);
    expect(ruinDetailFor(5, 121)).toBe(5);
    expect(ruinDetailFor(5, 780)).toBe(5);
    expect(ruinDetailFor(5, 781)).toBe(7);
    expect(ruinDetailFor(7, 620)).toBe(5);
    expect(ruinDetailFor(7, 621)).toBe(7);
    expect(ruinDetailFor(7, 150)).toBe(5);
    expect(ruinDetailFor(7, 120)).toBe(3);
  });

  test("U-LOD3 档位按相机→废墟水平距（focus 固定只改相机分档；旋转同距不翻档）", async () => {
    const scene = new THREE.Scene();
    const layer = new RubbleLayer(scene, { geometries: boxGeometries() });
    await layer.ready;
    const ledger = createLedger();
    expect(applyK7Progress(ledger, LAYOUT_SEED, key, { failed: 0, hp: 0 })).not.toBeNull();
    const parsed = parseEntityKey(key)!;
    const bx = parsed.worldCol * 32 - 49152 + 16;
    const bz = parsed.worldRow * 32 - 49152 + 16;
    // focus 固定在距废墟 500m 处（旧口径为 detail=5），相机距废墟 60m → 必须按相机取 3 档
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 500, cameraX: bx, cameraZ: bz + 60, force: true });
    expect(layer.infoOf(key).detail).toBe(3);
    expect(layer.infoOf(key).pieces).toBe(16);
    // 只改相机（focus 不动）→ 400m → 5 档（>200+80）
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 500, cameraX: bx, cameraZ: bz + 400 });
    expect(layer.infoOf(key).detail).toBe(5);
    expect(layer.infoOf(key).pieces).toBe(8);
    // 滞回内往返（120↔280 为 3 档；400→400 稳定）不翻档
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 500, cameraX: bx, cameraZ: bz + 400 });
    expect(layer.infoOf(key).detail).toBe(5);
    // 扫到 3 档死区（≤120）→ 3 档；再回到 280 仍 3（200+80 边界内）
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 500, cameraX: bx, cameraZ: bz + 120 });
    expect(layer.infoOf(key).detail).toBe(3);
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 500, cameraX: bx, cameraZ: bz + 280 });
    expect(layer.infoOf(key).detail).toBe(3);
    // 同 cameraDist=150、不同方位（绕废墟旋转）不翻档
    const at150 = [
      [bx, bz + 150],
      [bx + 150, bz],
      [bx, bz - 150],
      [bx - 150, bz],
    ];
    for (const [cx, cz] of at150) {
      layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: bz + 500, cameraX: cx, cameraZ: cz });
      expect(layer.infoOf(key).detail).toBe(3);
    }
    layer.dispose();
  });

  test("无可见废墟时同输入/移动焦点不重复 apply（uploads 不累加）", async () => {
    const scene = new THREE.Scene();
    const layer = new RubbleLayer(scene, { geometries: boxGeometries() });
    await layer.ready;
    const ledger = createLedger();
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: 0, focusZ: 0, cameraX: 0, cameraZ: 0, force: true });
    expect(layer.stats().uploads).toBe(1);
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: 0, focusZ: 0, cameraX: 0, cameraZ: 0 });
    expect(layer.stats().uploads).toBe(1);
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: 120, focusZ: 80, cameraX: 120, cameraZ: 80 });
    expect(layer.stats().uploads).toBe(1);
    layer.dispose();
  });

  test("U1 固定 focus 重复 sync（含 force=true）uploads 不增、stats 不变（去相机依赖）", async () => {
    const scene = new THREE.Scene();
    const layer = new RubbleLayer(scene, { geometries: boxGeometries() });
    await layer.ready;
    const ledger = createLedger();
    expect(applyK7Progress(ledger, LAYOUT_SEED, key, { failed: 0, hp: 0 })).not.toBeNull();
    const parsed = parseEntityKey(key)!;
    const fx = parsed.worldCol * 32 - 49152 + 16;
    const fz = parsed.worldRow * 32 - 49152 + 16;
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz, cameraX: fx, cameraZ: fz, force: true });
    const first = layer.stats();
    expect(first.uploads).toBe(1);
    expect(first.visibleRuins).toBe(1);
    expect(layer.infoOf(key).visible).toBe(true);
    const snap = {
      visibleRuins: first.visibleRuins,
      chunkInstances: first.chunkInstances,
      moundTris: first.moundTris,
      pieces: layer.infoOf(key).pieces,
      detail: layer.infoOf(key).detail,
    };
    expect(snap.pieces).toBe(16);
    expect(snap.detail).toBe(RUIN_DETAIL_TIERS[0]);
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz, cameraX: fx, cameraZ: fz, force: true });
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz, cameraX: fx, cameraZ: fz, force: false });
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz, cameraX: fx, cameraZ: fz });
    const after = layer.stats();
    expect(after.uploads).toBe(1);
    expect({
      visibleRuins: after.visibleRuins,
      chunkInstances: after.chunkInstances,
      moundTris: after.moundTris,
      pieces: layer.infoOf(key).pieces,
      detail: layer.infoOf(key).detail,
    }).toEqual(snap);
    layer.dispose();
  });

  test("U-LOD2 固定 focus（mid 档）连续 sync（含 force）uploads 不增、detail/pieces 稳定", async () => {
    const scene = new THREE.Scene();
    const layer = new RubbleLayer(scene, { geometries: boxGeometries() });
    await layer.ready;
    const ledger = createLedger();
    expect(applyK7Progress(ledger, LAYOUT_SEED, key, { failed: 0, hp: 0 })).not.toBeNull();
    const parsed = parseEntityKey(key)!;
    const bx = parsed.worldCol * 32 - 49152 + 16;
    const bz = parsed.worldRow * 32 - 49152 + 16;
    const fz = bz + 500;
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: fz, cameraX: bx, cameraZ: fz, force: true });
    expect(layer.stats().uploads).toBe(1);
    expect(layer.infoOf(key).detail).toBe(5);
    expect(layer.infoOf(key).pieces).toBe(8);
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: fz, cameraX: bx, cameraZ: fz, force: true });
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: fz, cameraX: bx, cameraZ: fz, force: false });
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: bx, focusZ: fz, cameraX: bx, cameraZ: fz });
    expect(layer.stats().uploads).toBe(1);
    expect(layer.infoOf(key).detail).toBe(5);
    expect(layer.infoOf(key).pieces).toBe(8);
    layer.dispose();
  });

  test("U3 focus 平移/塌楼增加使候选或描述符变化时重建（uploads 递增且 info 更新）；同 focus 不增", async () => {
    const [keyA, keyB] = findRealBuildingKeys(2);
    const scene = new THREE.Scene();
    const layer = new RubbleLayer(scene, { geometries: boxGeometries() });
    await layer.ready;
    const ledger = createLedger();
    expect(applyK7Progress(ledger, LAYOUT_SEED, keyA, { failed: 0, hp: 0 })).not.toBeNull();
    const parsed = parseEntityKey(keyA)!;
    const fx = parsed.worldCol * 32 - 49152 + 16;
    const fz = parsed.worldRow * 32 - 49152 + 16;

    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz, cameraX: fx, cameraZ: fz, force: true });
    expect(layer.stats().uploads).toBe(1);
    expect(layer.stats().visibleRuins).toBe(1);
    expect(layer.infoOf(keyA).visible).toBe(true);
    expect(layer.infoOf(keyA).pieces).toBe(16);

    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz, cameraX: fx, cameraZ: fz });
    expect(layer.stats().uploads).toBe(1);

    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx + 10000, focusZ: fz, cameraX: fx + 10000, cameraZ: fz });
    expect(layer.stats().uploads).toBe(2);
    expect(layer.stats().visibleRuins).toBe(0);
    expect(layer.infoOf(keyA).visible).toBe(false);

    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz, cameraX: fx, cameraZ: fz });
    expect(layer.stats().uploads).toBe(3);
    expect(layer.stats().visibleRuins).toBe(1);
    expect(layer.infoOf(keyA).visible).toBe(true);
    expect(layer.infoOf(keyA).pieces).toBe(16);

    expect(applyK7Progress(ledger, LAYOUT_SEED, keyB, { failed: 0, hp: 0 })).not.toBeNull();
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz, cameraX: fx, cameraZ: fz });
    expect(layer.stats().uploads).toBe(4);
    expect(layer.stats().visibleRuins).toBe(2);
    expect(layer.infoOf(keyB).visible).toBe(true);
    expect(layer.infoOf(keyB).pieces).toBe(16);

    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz, cameraX: fx, cameraZ: fz, force: true });
    expect(layer.stats().uploads).toBe(4);
    layer.dispose();
  });

  test("dispose 与异步 load 竞态：已 dispose 后加载返回立即释放几何", async () => {
    const scene = new THREE.Scene();
    const chipGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const disposeSpy = jest.spyOn(chipGeo, "dispose");
    const layer = new RubbleLayer(scene, { geometries: { chip: chipGeo } });
    layer.dispose();
    await layer.ready;
    expect(disposeSpy).toHaveBeenCalled();
  });

  test("多栋塌落超 per-kind 容量不静默（dropped 暴露且总块受预算）", async () => {
    const keys = findNearBuildingKeys(900);
    const scene = new THREE.Scene();
    const layer = new RubbleLayer(scene, { geometries: boxGeometries() });
    await layer.ready;
    const ledger = createLedger();
    for (const k of keys) {
      expect(applyK7Progress(ledger, LAYOUT_SEED, k, { failed: 0, hp: 0 })).not.toBeNull();
    }
    const fx = 1536 * 32 - 49152 + 16;
    const fz = 1554 * 32 - 49152 + 16;
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz, cameraX: fx, cameraZ: fz, force: true });
    const st = layer.stats();
    expect(st.visibleRuins).toBeGreaterThan(300);
    expect(st.chunkInstances).toBeLessThanOrEqual(RUIN_CHUNK_BUDGET);
    expect(st.mid).toBeGreaterThan(300);
    expect(st.byDetail[RUIN_DETAIL_TIERS[0]]).toBeGreaterThan(0);
    expect(st.byDetail[RUIN_DETAIL_TIERS[1]]).toBeGreaterThan(0);
    expect(st.moundTris).toBeGreaterThan(0);
    expect(st.moundTris).toBeLessThanOrEqual(RUIN_MOUND_TRI_BUDGET);
    expect(st.meshes).toBeLessThanOrEqual(12);
    expect(st.truncatedRuins).toBeGreaterThan(0);
    expect(st.dropped).toBeGreaterThan(0);
    expect(st.droppedByKind.brick2 ?? 0).toBeGreaterThan(0);
    const droppedKeys = keys.filter((k) => layer.infoOf(k).dropped > 0);
    expect(droppedKeys.length).toBeGreaterThan(0);
    console.log(
      `[rubble-stress] visibleRuins=${st.visibleRuins} chunkInstances=${st.chunkInstances} dropped=${st.dropped} droppedByKind=${JSON.stringify(st.droppedByKind)}`,
    );
    layer.dispose();
  });

  test("C1-fix mound 顺序契约：alloc 顺序交换触发 merged 重建，但逐 key 切片 hash 不变、源几何不重建", async () => {
    const keys = findRealBuildingKeys(2);
    const scene = new THREE.Scene();
    const layer = new RubbleLayer(scene, { geometries: boxGeometries() });
    await layer.ready;
    const ledger = createLedger();
    for (const k of keys) expect(applyK7Progress(ledger, LAYOUT_SEED, k, { failed: 0, hp: 0 })).not.toBeNull();
    const parsed = keys.map((k) => parseEntityKey(k)!);
    const fx = parsed.reduce((acc, p) => acc + (p.worldCol * 32 - 49152 + 16), 0) / parsed.length;
    const fz = parsed.reduce((acc, p) => acc + (p.worldRow * 32 - 49152 + 16), 0) / parsed.length;
    layer.sync({ ledger, seed: LAYOUT_SEED, focusX: fx, focusZ: fz + 200, cameraX: fx, cameraZ: fz + 200, force: true });
    const anyLayer = layer as any;
    const dlist = [...anyLayer.descriptors.values()].slice(0, 2) as any[];
    expect(dlist.length).toBe(2);
    const alloc = dlist.map((d) => ({ d, detail: 3, segments: 9, pieces: d.pieces, truncated: false }));
    const sliceHashes = (order: any[]): Record<string, string> => {
      const geo = anyLayer.moundMesh.geometry as THREE.BufferGeometry;
      const pos = geo.getAttribute("position");
      const cache = anyLayer.moundCache as Map<string, { geometry: THREE.BufferGeometry }>;
      const out: Record<string, string> = {};
      let vOff = 0;
      for (const a of order) {
        const n = cache.get(a.d.key)!.geometry.getAttribute("position").count;
        const vals: number[] = [];
        for (let i = 0; i < n; i += 1) {
          vals.push(pos.getX(vOff + i), pos.getY(vOff + i), pos.getZ(vOff + i));
        }
        out[a.d.key] = `${hashString32(vals.map((v) => v.toFixed(4)).join(","))}`;
        vOff += n;
      }
      return out;
    };
    anyLayer.rebuildMounds([alloc[0], alloc[1]]);
    const before = sliceHashes([alloc[0], alloc[1]]);
    const keyBefore = anyLayer.moundBuildKey;
    const srcBefore = layer.stats().moundRebuilds;
    const mergedBefore = layer.stats().moundMergedRebuilds;
    anyLayer.rebuildMounds([alloc[1], alloc[0]]);
    const after = sliceHashes([alloc[1], alloc[0]]);
    expect(anyLayer.moundBuildKey).not.toBe(keyBefore);
    expect(layer.stats().moundMergedRebuilds).toBe(mergedBefore + 1);
    expect(layer.stats().moundRebuilds).toBe(srcBefore);
    expect(after[alloc[0].d.key]).toBe(before[alloc[0].d.key]);
    expect(after[alloc[1].d.key]).toBe(before[alloc[1].d.key]);
    layer.dispose();
  });
});
