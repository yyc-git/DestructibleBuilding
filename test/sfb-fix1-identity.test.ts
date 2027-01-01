// bug-files: demos/v3-1-1-demo/src/core/l3Window.ts, demos/v3-1-1-demo/src/core/layout.ts, demos/v3-1-1-demo/src/core/genBlock.ts
// test-change: FIX1-BE 新增跨 level/滑窗/坐标偏移身份与真 vendor parts 序列断言 + vendorBlock world 字段注入单测；C-fix0 旧 window/mapPlan 断言迁至 l3Window/gridCity/worldData 单源 API
// real-chain: scripts/chain-k7.mjs --scenario identity / sign（node 自研 gen）
import { spawnSync } from "node:child_process";
import path from "node:path";
import { LAYOUT_SEED, neonBlockFieldsOf } from "../src/core/layout";
import { l3TileOfCell, windowBlockSpecAt } from "../src/core/l3Window";
import { buildingGridSpecAt } from "../src/core/gridCity";
import { cellLookAt, getWorldData } from "../src/core/worldData";
import { WORLD_CELLS_PER_SIDE } from "../src/core/worldCoords";
import { IMPL_VERSION } from "../src/core/genBlock";
import { applyWorldFields, kindForSpec } from "../src/core/genBlock";

const root = path.resolve(__dirname, "..");
const world = getWorldData(LAYOUT_SEED);

const STABLE_FIELDS = [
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
] as const;

function collectBuildingCells(limit: number): Array<{ col: number; row: number }> {
  const out: Array<{ col: number; row: number }> = [];
  const tileCells = 32;
  const tilesPerSide = Math.ceil(WORLD_CELLS_PER_SIDE / tileCells);
  outer: for (let tx = 0; tx < tilesPerSide; tx += 7) {
    for (let tz = 0; tz < tilesPerSide; tz += 7) {
      for (const o of [4, 12, 20, 28]) {
        for (const s of [4, 12, 20, 28]) {
          const col = tx * tileCells + o;
          const row = tz * tileCells + s;
          if (!windowBlockSpecAt(LAYOUT_SEED, col, row)) continue;
          out.push({ col, row });
          if (out.length >= limit) break outer;
        }
      }
    }
  }
  return out;
}

function runChain(args: string[]): Record<string, any> {
  const res = spawnSync(process.execPath, [path.join(root, "scripts", "chain-k7.mjs"), ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 120000,
  });
  if (res.status !== 0) {
    throw new Error(`chain-k7 failed status=${res.status} args=${args.join(" ")}\n${res.stderr || res.stdout}`);
  }
  const lines = (res.stdout || "")
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim().startsWith("{"));
  return JSON.parse(lines[lines.length - 1]) as Record<string, any>;
}

describe("FIX1-BE 建筑身份/样式单源（worldData）", () => {
  test("同 key 跨 tile/level/window 稳定字段与 worldData.cellLookAt 全等（单源无窗口状态）", () => {
    const cells = collectBuildingCells(40);
    expect(cells.length).toBe(40);
    const tiles = new Set(cells.map(({ col, row }) => {
      const t = l3TileOfCell(col, row);
      return `${t.tx},${t.tz}`;
    }));
    expect(tiles.size).toBeGreaterThan(1);

    for (const { col, row } of cells) {
      const spec1 = windowBlockSpecAt(LAYOUT_SEED, col, row);
      expect(spec1).not.toBeNull();
      if (!spec1) continue;
      // 重复取同 key：无 level/window 入参，结果逐字段稳定
      const spec2 = windowBlockSpecAt(LAYOUT_SEED, col, row);
      expect(spec2).not.toBeNull();
      const look = cellLookAt(world, col, row);
      const grid = buildingGridSpecAt(LAYOUT_SEED, col, row);
      expect(grid).not.toBeNull();
      if (grid) {
        expect(spec1.x).toBe(grid.x);
        expect(spec1.z).toBe(grid.z);
        expect(spec1.kind).toBe(grid.kind);
        expect(spec1.floors).toBe(grid.floors);
        expect(spec1.style).toBe(grid.style);
        expect(spec1.variant).toBe(grid.variant);
        expect(spec1.design).toBe(grid.design);
        expect(spec1.partitions).toBe(grid.partitions);
        expect(spec1.furniture).toBe(grid.furniture);
        expect(spec1.retail).toBe(grid.retail);
        expect(spec1.traditional).toBe(grid.traditional);
        expect(spec1.district).toBe(grid.district);
      }
      for (const field of STABLE_FIELDS) {
        expect(spec1[field]).toBe(look[field as keyof typeof look]);
        expect(spec2![field]).toBe(spec1[field]);
      }
    }
  });

  test("windowBlockSpecAt 稳定字段与 layout 统一构造器同源（channel/back/brand/address 非 undefined）", () => {
    const cells = collectBuildingCells(40);
    expect(cells.length).toBe(40);
    let checked = 0;
    let definedCount = 0;
    for (const { col, row } of cells) {
      const spec = windowBlockSpecAt(LAYOUT_SEED, col, row);
      if (!spec) continue;
      checked += 1;
      const expected = neonBlockFieldsOf(spec.col, spec.row, spec.x, spec.z);
      expect(spec.channel).toBe(expected.channel);
      expect(spec.back).toBe(expected.back);
      expect(spec.brand).toBe(expected.brand);
      expect(spec.address).toBe(expected.address);
      if (
        spec.channel !== undefined &&
        spec.back !== undefined &&
        spec.brand !== undefined &&
        spec.address !== undefined
      ) {
        definedCount += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(definedCount).toBe(checked);
  });

  test("自研 gen + P3b：同 key 跨 level/坐标偏移后 style/variant/design 与 parts kind 序列不变", () => {
    const out = runChain(["--scenario", "identity"]);
    expect(out.errors).toEqual([]);
    expect(out.fieldMismatches).toEqual([]);
    expect(out.commonKeys).toBeGreaterThan(0);
    expect(out.gen.length).toBeGreaterThanOrEqual(5);
    for (const v of out.gen) {
      expect(v.styleEqualsSpec).toBe(true);
      expect(v.variantEqualsSpec).toBe(true);
      expect(v.designEqualsSpec).toBe(true);
      expect(v.kindEqualsSpec).toBe(true);
      expect(v.partsCount).toBeGreaterThan(0);
      expect(v.partsSeqEqual).toBe(true);
    }
    const shifted = out.gen.filter((v: any) => String(v.label).startsWith("shift"));
    expect(shifted.length).toBe(2);
    expect(new Set(out.gen.map((v: any) => v.localX)).size).toBeGreaterThan(1);
  });

  test("自研 gen retail 建筑：signParts>0 且 signColorHex 非白/黑/none", () => {
    const out = runChain(["--scenario", "sign"]);
    expect(out.errors).toEqual([]);
    expect(out.retailDerived).toBe(true);
    expect(out.signParts).toBeGreaterThan(0);
    expect(out.signColorHex).toMatch(/^0x[0-9a-f]{6}$/);
    expect(["0xffffff", "0x000000", "none"]).not.toContain(out.signColorHex);
  });

  test("implVersion 为自研实现标识", () => {
    expect(IMPL_VERSION).toBe("v311-self");
    expect(IMPL_VERSION).not.toMatch(/ddb3|oracle|vendor/i);
  });

  test("applyWorldFields/kindForSpec：worldData 字段与 __world* 注入 block（per-block district）", () => {
    const spec = {
      district: "bay",
      kind: "H",
      retail: true,
      traditional: false,
      partitions: 2,
      furniture: 1,
      style: 3,
      variant: 1,
      design: 3,
      channel: 2,
      back: false,
      brand: 1,
      address: 7,
    };
    const block: Record<string, any> = {};
    applyWorldFields(block, spec);
    expect(kindForSpec({ district: "bay", kind: "H" })).toBe("h");
    expect(kindForSpec({ district: "neon", kind: "H" })).toBe("H");
    expect(block.kind).toBe("h");
    expect(block.style).toBe(3);
    expect(block.variant).toBe(1);
    expect(block.design).toBe(3);
    expect(block.__worldStyle).toBe(3);
    expect(block.__worldVariant).toBe(1);
    expect(block.__worldDesign).toBe(3);
    expect(block.channel).toBe(2);
    expect(block.back).toBe(false);
    expect(block.brand).toBe(1);
    expect(block.address).toBe(7);
  });
});
