// test-change: B2 TASK A-D11 无 cap：删除旧 near-promotion K=1（cap 名额服务），迁移为无 cap 近场保留 + planeData 无关断言
import {
  L3LodIndex,
  createLodSelectionOut,
  lodExtIdOf,
  lodSectorXOf,
  lodSectorZOf,
  tierForDistance,
  type LodSectorSource,
} from "../src/core/lodPlan";
import { WORLD_HALF } from "../src/core/worldCoords";

function makeSource(entries: Array<{ x: number; z: number; floors: number }>): LodSectorSource {
  return {
    forEachBuilding(sx, sz, visit) {
      for (const e of entries) {
        const sxE = lodSectorXOf(e.x);
        const szE = lodSectorZOf(e.z);
        if (sx !== sxE || sz !== szE) continue;
        const col = Math.floor((e.x + WORLD_HALF) / 32);
        const row = Math.floor((e.z + WORLD_HALF) / 32);
        visit({ key: `b:${col},${row}`, worldCol: col, worldRow: row, x: e.x, z: e.z, floors: e.floors, district: "bay" });
      }
    },
  };
}

const extOf = (x: number, z: number) =>
  lodExtIdOf(Math.floor((x + WORLD_HALF) / 32), Math.floor((z + WORLD_HALF) / 32));

describe("A-D11 无 cap 近场保留（旧 near-promotion 迁移）", () => {
  test("both near buildings assigned by distance (no cap competition; planeData irrelevant)", () => {
    const source = makeSource([
      { x: -16, z: 16, floors: 8 },
      { x: 80, z: 16, floors: 10 },
    ]);
    const planeData = new Float32Array(24);
    planeData[0] = 1;
    const idx = new L3LodIndex(source);
    idx.syncReach(0, 16);
    idx.plan(0, 16, planeData, createLodSelectionOut());
    expect(idx.tierOfExt(extOf(-16, 16))).toBe(
      tierForDistance(Math.hypot(-16, 0), -1),
    );
    expect(idx.tierOfExt(extOf(80, 16))).toBe(tierForDistance(Math.hypot(80, 0), -1));
    expect(idx.tierOfExt(extOf(-16, 16))).toBe(0);
    expect(idx.tierOfExt(extOf(80, 16))).toBe(tierForDistance(Math.hypot(80, 0), -1));
  });

  test("near tier0 stays tier0 when focus moves slightly; no incumbent-margin tier swap needed without cap", () => {
    const source = makeSource([
      { x: 16, z: 16, floors: 8 },
      { x: 304, z: 16, floors: 8 },
    ]);
    const idx = new L3LodIndex(source);
    idx.syncReach(16, 16);
    idx.plan(16, 16, null, createLodSelectionOut());
    expect(idx.tierOfExt(extOf(16, 16))).toBe(0);
    expect(idx.tierOfExt(extOf(304, 16))).toBe(tierForDistance(288, -1));

    const out = createLodSelectionOut();
    idx.plan(286, 16, null, out);
    expect(idx.tierOfExt(extOf(16, 16))).toBe(
      tierForDistance(Math.hypot(270, 0), 0),
    );
    expect(idx.tierOfExt(extOf(304, 16))).toBe(tierForDistance(18, tierForDistance(288, -1)));
  });
});
