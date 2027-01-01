import { buildingGridSpecAt } from "./gridCity.ts";
import { DISTRICTS, STYLE_CELL, STYLE_CELLS_SIDE, cityStyleOf, styleForWorld, type District } from "./style.ts";
import { WORLD_CELL, worldColOfX, worldRowOfZ, worldXOfCol, worldZOfRow } from "./worldCoords.ts";

const STYLE_CELL_SIDE = STYLE_CELLS_SIDE;
const STYLE_CELL_CENTER = STYLE_CELL_SIDE / 2;
const CELLS_PER_STYLE_CELL = STYLE_CELL / WORLD_CELL;

export interface FocusPoint {
  x: number;
  z: number;
}

export function parseSeed(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n);
}

export function parseStyle(raw: string | null): District | null {
  return raw !== null && (DISTRICTS as readonly string[]).includes(raw) ? (raw as District) : null;
}

function styleCellsByDistance(seed: number, style: District): Array<{ cx: number; cz: number }> {
  const cells: Array<{ cx: number; cz: number; d: number }> = [];
  for (let cz = 0; cz < STYLE_CELL_SIDE; cz += 1) {
    for (let cx = 0; cx < STYLE_CELL_SIDE; cx += 1) {
      if (cityStyleOf(seed, cx, cz) !== style) continue;
      cells.push({
        cx,
        cz,
        d: Math.max(Math.abs(cx - STYLE_CELL_CENTER), Math.abs(cz - STYLE_CELL_CENTER)),
      });
    }
  }
  cells.sort((a, b) => a.d - b.d || a.cz - b.cz || a.cx - b.cx);
  return cells.map(({ cx, cz }) => ({ cx, cz }));
}

function nearestBuildingInStyleCell(
  seed: number,
  style: District,
  cx: number,
  cz: number,
): FocusPoint | null {
  const colStart = cx * CELLS_PER_STYLE_CELL;
  const rowStart = cz * CELLS_PER_STYLE_CELL;
  const colMid = colStart + CELLS_PER_STYLE_CELL / 2;
  const rowMid = rowStart + CELLS_PER_STYLE_CELL / 2;
  for (let r = 0; r <= CELLS_PER_STYLE_CELL / 2; r += 1) {
    for (let dr = -r; dr <= r; dr += 1) {
      for (let dc = -r; dc <= r; dc += 1) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== r) continue;
        const col = colMid + dc;
        const row = rowMid + dr;
        if (col < colStart || col >= colStart + CELLS_PER_STYLE_CELL) continue;
        if (row < rowStart || row >= rowStart + CELLS_PER_STYLE_CELL) continue;
        const spec = buildingGridSpecAt(seed, col, row);
        if (spec && spec.district === style) {
          return { x: worldXOfCol(col), z: worldZOfRow(row) };
        }
      }
    }
  }
  return null;
}

export function initialFocusFor(seed: number, style: District | null): FocusPoint {
  if (style === null) return { x: 0, z: 0 };
  if (styleForWorld(seed, 0, 0) === style) {
    const center = buildingGridSpecAt(seed, worldColOfX(0), worldRowOfZ(0));
    if (center) return { x: 0, z: 0 };
  }
  for (const cell of styleCellsByDistance(seed, style)) {
    const found = nearestBuildingInStyleCell(seed, style, cell.cx, cell.cz);
    if (found) return found;
  }
  return { x: 0, z: 0 };
}

export function buildParamsUrl(href: string, input: { style?: string; seed?: string }): string {
  const url = new URL(href);
  const style = parseStyle(input.style ?? null);
  if (style) url.searchParams.set("style", style);
  const seed = parseSeed(input.seed ?? null);
  if (seed !== null) url.searchParams.set("seed", String(seed));
  return url.toString();
}
