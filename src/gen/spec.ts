/**
 * Self-hosted demo block spec derivation (Phase 3c).
 *
 * Uses the rewrite map tables (`gen/data/maps.ts`, extracted from the vendor map tables) so
 * the demo generator consumes the same district/kind/floor/style data as the oracle, while
 * staying independent of `demos/v3-1-1-demo` runtime modules.
 *
 * Grid convention matches vendor K7 (10x10 cells, 32m pitch, span 160):
 *   x = col * 32 - 144, z = row * 32 - 144  -> grid index floor((x + span) / 32) === col.
 */
// branch-justification: ①district 名（bay/sakura/neon）与 map 表字符（"0"/"h"/"H" 等）是
//   `gen/data/maps.ts` 冻结数据契约；②配置化会把演示 spec 与 oracle map 表拆成两套。
import {
  JF,
  LF,
  isRetailKind,
  isTraditionalKind,
  kindFloorsMax,
  neonBlockFieldsOf,
} from "./data/maps";
import type { District } from "./types";

export const DEMO_GRID = 10;
export const DEMO_CENTER_COL = 5;
export const DEMO_CENTER_ROW = 5;
export const DEMO_MAX_FLOORS = 6;

export interface DemoBlockSpec {
  col: number;
  row: number;
  mapCol: number;
  mapRow: number;
  x: number;
  z: number;
  district: District;
  /** Raw kind from the map table (case preserved, used for retail/traditional checks). */
  kind: string;
  /** Kind passed to the generator/block (lowercased for bay/sakura, as vendor kindForSpec). */
  kindForBlock: string;
  floors: number;
  style: number;
  variant: number;
  design: number;
  partitions: number;
  furniture: number;
  retail: boolean;
  traditional: boolean;
  channel: number;
  back: boolean;
  brand: number;
  address: number;
}

function mix32(a: number, b: number, c: number, d: number): number {
  let h = Math.imul(a + 0x9e3779b9, 0x85ebca6b) >>> 0;
  h = (h ^ Math.imul(b + 0x165667b1, 0xc2b2ae35)) >>> 0;
  h = (h ^ Math.imul(c + 0x27d4eb2f, 0x9e3779b1)) >>> 0;
  h = (h ^ Math.imul(d + 0x1b873593, 0x7feb352d)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

function cellCoord(col: number, row: number): { x: number; z: number } {
  return { x: col * 32 - 144, z: row * 32 - 144 };
}

function mapKindAt(district: District, mapCol: number, mapRow: number): string {
  const c10 = ((mapCol % 10) + 10) % 10;
  const r10 = ((mapRow % 10) + 10) % 10;
  // branch-justification: ①neon 用 LF 表，bay/sakura 用 JF 表，是 vendor map 表冻结口径；
  //   ②表名是数据来源标识，不是运行期策略配置。
  return district === "neon" ? LF[r10][c10] : JF[r10][c10];
}

export function callDistrictOfSpec(spec: Pick<DemoBlockSpec, "district" | "kindForBlock" | "traditional">): District {
  // Vendor windowBlockSpecAt/building branch: bay + traditional/h renders with sakura district.
  return spec.district === "bay" && (spec.traditional || spec.kindForBlock === "h")
    ? "sakura"
    : spec.district;
}

export function demoBlockSpecAt(
  district: District,
  col: number,
  row: number,
  seed = 1,
  mapOffset = 0,
): DemoBlockSpec | null {
  const mapCol = (((col + mapOffset) % 10) + 10) % 10;
  const mapRow = (((row + mapOffset * 3) % 10) + 10) % 10;
  const kind = mapKindAt(district, mapCol, mapRow);
  const rawFloors = kindFloorsMax(kind, district);
  if (!(rawFloors > 0)) return null;
  const kindForBlock = district === "neon" ? kind : kind.toLowerCase();
  const { x, z } = cellCoord(col, row);
  const regionShift = district === "bay" ? 0 : district === "sakura" ? 1 : 2;
  const style = (mix32(seed, mapCol, mapRow, 0x5354) + regionShift * 3) % 8;
  const variant = (mix32(seed, mapCol, mapRow, 0x5641) + regionShift) % 4;
  const design = style + (mix32(seed, mapCol, mapRow, 0x4448) % 2 === 0 ? 8 : 0);
  const neon = neonBlockFieldsOf(mapCol, mapRow, x, z);
  const floors = Math.max(1, Math.min(DEMO_MAX_FLOORS, rawFloors));
  return {
    col,
    row,
    mapCol,
    mapRow,
    x,
    z,
    district,
    kind,
    kindForBlock,
    floors,
    style,
    variant,
    design,
    partitions: 2,
    furniture: 1,
    retail: isRetailKind(kind),
    traditional: isTraditionalKind(kind),
    ...neon,
  };
}

/** Deterministic 3x3 neighborhood around the primary cell (center guaranteed non-park). */
export function createDemoSpecs(
  district: District,
  seed = 1,
  radius = 1,
): DemoBlockSpec[] {
  let offset = ((seed * 7) % 100 + 100) % 100;
  let primary: DemoBlockSpec | null = null;
  for (let tries = 0; tries < 100 && !primary; tries += 1) {
    primary = demoBlockSpecAt(district, DEMO_CENTER_COL, DEMO_CENTER_ROW, seed, offset);
    if (!primary) offset += 1;
  }
  if (!primary) return [];
  const specs: DemoBlockSpec[] = [];
  for (let col = DEMO_CENTER_COL - radius; col <= DEMO_CENTER_COL + radius; col += 1) {
    for (let row = DEMO_CENTER_ROW - radius; row <= DEMO_CENTER_ROW + radius; row += 1) {
      const spec =
        col === DEMO_CENTER_COL && row === DEMO_CENTER_ROW
          ? primary
          : demoBlockSpecAt(district, col, row, seed, offset);
      if (spec) specs.push(spec);
    }
  }
  return specs;
}

export function primarySpecOf(specs: readonly DemoBlockSpec[]): DemoBlockSpec | null {
  return (
    specs.find((s) => s.col === DEMO_CENTER_COL && s.row === DEMO_CENTER_ROW) ?? specs[0] ?? null
  );
}
