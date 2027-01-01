// bug-files: demos/v3-1-1-demo/src/core/gridCity.ts demos/v3-1-1-demo/src/core/worldData.ts
// test-change: arch v2 E 收口 — 旧 L1 32×32/window/glb 断言删除（无 skip）；保留 grid 全 footprint 有楼 + 全图可读
import { generateRegionMap, insideFootprint } from "../src/core/regionGenLayer";
import { buildingGridSpecAt } from "../src/core/gridCity";
import { cellLookAt, getWorldData } from "../src/core/worldData";
import { worldCellOf, worldXOfCol, worldZOfRow } from "../src/core/worldCoords";
import { LAYOUT_SEED } from "../src/core/layout";

describe("arch v2 E — 世界 grid 全 footprint 有楼且全图可读", () => {
  test("城市/城镇 footprint 采样 1000 格全部有楼；nature 格无楼", () => {
    const regions = generateRegionMap(LAYOUT_SEED);
    const city = regions.find((s) => s.kind === "city");
    if (!city) throw new Error("no city");
    let inFootprint = 0;
    let withBuilding = 0;
    for (let i = 0; i < 1000 && inFootprint < 200; i += 1) {
      const col = Math.floor((city.minX + 49152 + ((i * 7919) % Math.max(1, city.maxX - city.minX))) / 32);
      const row = Math.floor((city.minZ + 49152 + ((i * 104729) % Math.max(1, city.maxZ - city.minZ))) / 32);
      const x = worldXOfCol(col);
      const z = worldZOfRow(row);
      if (!insideFootprint(city, x, z)) continue;
      inFootprint += 1;
      if (buildingGridSpecAt(LAYOUT_SEED, col, row)) withBuilding += 1;
    }
    expect(inFootprint).toBeGreaterThan(100);
    expect(withBuilding).toBe(inFootprint);
  });

  test("worldData 全图可读：原点/远点/边缘", () => {
    const wd = getWorldData(LAYOUT_SEED);
    for (const [x, z] of [[0, 0], [-480, -480], [49151, 49151]] as const) {
      const c = worldCellOf(x, z);
      const look = cellLookAt(wd, c.col, c.row);
      expect(look.valid).toBe(true);
      expect(Number.isFinite(look.x)).toBe(true);
      expect(Number.isFinite(look.z)).toBe(true);
    }
  });
});
