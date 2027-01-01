// bug-files: demos/v3-1-1-demo/src/core/l3Window.ts demos/v3-1-1-demo/src/core/gridCity.ts
// test-change: C2b/C2-fix2 + B2 M2 纯相机单锚/新档表（260）
import { LAYOUT_SEED, FULL_GRID_ORIGIN } from "../src/core/layout";
import { l3TileOfCell, l3TileOriginOf, l3TileSlotOf, windowBlockSpecAt } from "../src/core/l3Window";
import { buildingGridSpecAt } from "../src/core/gridCity";
import { cellLookAt, getWorldData } from "../src/core/worldData";
import { worldXOfCol, worldZOfRow } from "../src/core/worldCoords";
import { L3_LOD_BANDS, L3_LOD_OFF, tierForDistance } from "../src/core/lodPlan";
import { LOD_SECTOR_METERS, lodExtIdOf } from "../src/core/lodPlan";
import { WORLD_HALF } from "../src/core/worldCoords";
import { LodEngine } from "../src/render/lodEngine";
import type { LodSectorSource } from "../src/core/lodPlan";

describe("L3 tile 坐标与单源 spec", () => {
  test("tile 原点固定 + 本地槽位对齐世界格心（7×5=35 组）", () => {
    for (const col of [0, 1, 31, 32, 1536, 1567, 3071]) {
      for (const row of [0, 31, 32, 1536, 3071]) {
        const tile = l3TileOfCell(col, row);
        const origin = l3TileOriginOf(tile.tx, tile.tz);
        const slot = l3TileSlotOf(col, row);
        expect(slot.tx).toBe(tile.tx);
        expect(slot.localO).toBe(col - tile.tx * 32);
        expect(slot.localS).toBe(row - tile.tz * 32);
        expect(slot.localO).toBeGreaterThanOrEqual(0);
        expect(slot.localO).toBeLessThan(32);
        expect(slot.localX).toBe(32 * slot.localO + FULL_GRID_ORIGIN);
        expect(origin.x + slot.localX).toBe(worldXOfCol(col));
        expect(origin.z + slot.localZ).toBe(worldZOfRow(row));
      }
    }
  });

  test("windowBlockSpecAt 与 gridCity/cellLookAt 单源逐项一致（同 key 任意调用）", () => {
    const world = getWorldData(LAYOUT_SEED);
    let checked = 0;
    for (let col = 1536; col < 1568 && checked < 40; col += 1) {
      for (let row = 1536; row < 1568 && checked < 40; row += 1) {
        const g = buildingGridSpecAt(LAYOUT_SEED, col, row);
        if (!g) continue;
        const spec = windowBlockSpecAt(LAYOUT_SEED, col, row);
        const look = cellLookAt(world, col, row);
        expect(spec).not.toBeNull();
        if (!spec) continue;
        expect(spec.col).toBe(col);
        expect(spec.row).toBe(row);
        expect(spec.x).toBe(g.x);
        expect(spec.z).toBe(g.z);
        for (const f of [
          "kind",
          "floors",
          "style",
          "variant",
          "design",
          "partitions",
          "furniture",
          "retail",
          "traditional",
          "district",
        ] as const) {
          expect(spec[f]).toBe((look as unknown as Record<string, unknown>)[f]);
        }
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  test("跨 1024m tile 边界：相邻列/行落不同 tile，多 host 原点与本地槽位仍逐项对齐世界格心", () => {
    const cells: Array<[number, number]> = [
      [1535, 1535],
      [1536, 1535],
      [1535, 1536],
      [1536, 1536],
      [1570, 1570],
      [1600, 1570],
    ];
    const tiles = new Set<string>();
    for (const [col, row] of cells) {
      const tile = l3TileOfCell(col, row);
      const origin = l3TileOriginOf(tile.tx, tile.tz);
      const slot = l3TileSlotOf(col, row);
      tiles.add(`${tile.tx},${tile.tz}`);
      expect(slot.tx).toBe(tile.tx);
      expect(slot.tz).toBe(tile.tz);
      expect(slot.localO).toBe(col - tile.tx * 32);
      expect(slot.localS).toBe(row - tile.tz * 32);
      expect(origin.x + slot.localX).toBe(worldXOfCol(col));
      expect(origin.z + slot.localZ).toBe(worldZOfRow(row));
    }
    expect(l3TileOfCell(1535, 1535)).toEqual({ tx: 47, tz: 47 });
    expect(l3TileOfCell(1536, 1536)).toEqual({ tx: 48, tz: 48 });
    expect(tiles.size).toBeGreaterThanOrEqual(4);
  });
});

describe("LOD R1 5 档替换固定窗（B 口径逐楼 areaSide 缩放）", () => {
  test("5 bands 边界与迟滞：逐档初始半径 R / 保留 R+H / 进入 R-H / 最远档到 OFF", () => {
    expect(L3_LOD_BANDS.map((b) => b.radiusM)).toEqual([150, 300, 600, 1000, 3256]);
    expect(L3_LOD_BANDS.map((b) => b.hystM)).toEqual([24, 40, 60, 96, 256]);
    const n = L3_LOD_BANDS.length;
    for (let i = 0; i < n; i += 1) {
      const band = L3_LOD_BANDS[i];
      expect(tierForDistance(band.radiusM, -1)).toBe(i);
      expect(tierForDistance(band.radiusM + 0.001, -1)).toBe(i + 1);
      expect(tierForDistance(band.radiusM + band.hystM, i)).toBe(i);
      expect(tierForDistance(band.radiusM + band.hystM + 0.001, i)).toBe(i + 1);
      if (i > 0) {
        expect(tierForDistance(band.radiusM - band.hystM, i + 1)).toBe(i);
        expect(tierForDistance(band.radiusM - band.hystM + 0.001, i + 1)).toBe(i + 1);
      }
    }
    expect(tierForDistance(3256, 4)).toBe(4);
    expect(tierForDistance(3512, 4)).toBe(4);
    expect(tierForDistance(3512.001, 4)).toBe(5);
    expect(tierForDistance(3000, 5)).toBe(4);
    expect(tierForDistance(3000.001, 5)).toBe(5);
  });

  test("焦点 (0,16)：目标区 b:1536,1536 在候选内初始 tier0；焦心移远 400m 降档再回目标区升 tier0", () => {
    const world = getWorldData(LAYOUT_SEED);
    const look = cellLookAt(world, 1536, 1536);
    expect(look.valid).toBe(true);
    expect(look.lot).toBe("building");
    const x = look.x;
    const z = look.z;
    const sx = Math.floor((x + WORLD_HALF) / LOD_SECTOR_METERS);
    const sz = Math.floor((z + WORLD_HALF) / LOD_SECTOR_METERS);
    const source: LodSectorSource = {
      forEachBuilding(ax, az, visit) {
        if (ax !== sx || az !== sz) return;
        visit({
          key: "b:1536,1536",
          worldCol: 1536,
          worldRow: 1536,
          x,
          z,
          floors: look.floors,
          district: look.district,
        });
      },
    };
    const extId = lodExtIdOf(1536, 1536);
    const engine = new LodEngine(source);
    engine.update(0, 16, null);
    const idx = engine.getIndex();
    expect(idx.denseIndexOfExt(extId)).toBeGreaterThanOrEqual(0);
    expect(idx.tierOfExt(extId)).toBe(0);
    engine.update(400, 16, null);
    const farTier = idx.tierOfExt(extId);
    expect(farTier).toBeGreaterThanOrEqual(1);
    expect(farTier).toBeLessThanOrEqual(L3_LOD_OFF);
    expect(idx.isSelectedExt(extId)).toBe(true);
    engine.update(0, 16, null);
    expect(idx.tierOfExt(extId)).toBe(0);
  });
});
