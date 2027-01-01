#!/usr/bin/env node
// B2 低模实建探针：低模几何结构断言 + keep-level + 目标楼逐档实建 tri + 全城权重采样。
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);
const require = createRequire(import.meta.url);
const ts = require("typescript");
for (const ext of [".ts"]) {
  require.extensions[ext] = (m, f) => {
    const src = fs.readFileSync(f, "utf8");
    const out = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    m._compile(out, f);
  };
}
const THREE = require("three");
const { createGenSharedAssets, createGenCity, kindForSpec, runGenBuilding, applyWorldFields } = require("../src/core/genBlock.ts");
const { LAYOUT_SEED } = require("../src/core/layout.ts");
const { getWorldData, forEachBuildingInRect } = require("../src/core/worldData.ts");
const { windowBlockSpecAt } = require("../src/core/l3Window.ts");
const { makeK7Block } = require("../src/core/k7Destroy.ts");
const {
  K7_LOD_KEEP_LEVELS,
  K7_HOST_MAX_TIER,
  K7_HOST_TIER_COUNT,
  k7LodKeepLevelOf,
  packBatchMesh,
  collectDeadItems,
  resolveBatchGeometry,
} = require("../src/render/k7Build.ts");
const { mergeK7Batches } = require("../src/render/k7BatchMerge.ts");
const { resolveBatchGeometry: resolveGenGeometry } = require("../src/gen/render/resolver.ts");
const { LOWPOLY_TRI } = require("../src/render/lowpoly.ts");
const {
  L3_LOD_BANDS,
  L3_LOD_NONE,
  L3_LOD_OFF,
  L3_LOD_MAX_REACH,
  L3_LOD_TOTAL_TRI_BUDGET,
  L3_LOD_OVERHEAD_BUDGET,
  L3_LOD_SELECT_TRI_BUDGET,
  LOD_WEIGHT_BY_FLOORS_T0,
  LOD_WEIGHT_BY_FLOORS_T1,
  LOD_WEIGHT_BY_FLOORS_T2,
  LOD_WEIGHT_BY_FLOORS_T3,
  lodExtIdOf,
  L3LodIndex,
} = require("../src/core/lodPlan.ts");
const { AggregateLayer } = require("../src/render/aggregateLayer.ts");
const { FLOOR_H } = require("../src/gen/layout.ts");

const origWarn = console.warn;
console.warn = () => {};

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${ok ? "" : " | " + JSON.stringify(detail)}`);
};

function triCount(g) {
  const idx = g.getIndex();
  return idx ? Math.floor(idx.count / 3) : Math.floor(g.getAttribute("position").count / 3);
}

function geomFinite(g) {
  for (const name of ["position", "normal", "uv", "color", "atlasRect"]) {
    const attr = g.getAttribute(name);
    if (!attr) continue;
    const arr = attr.array;
    for (let i = 0; i < arr.length; i += 1) {
      if (!Number.isFinite(arr[i])) return false;
    }
  }
  return true;
}

function normalsUnit(g) {
  const normal = g.getAttribute("normal");
  if (!normal) return { ok: false, maxErr: Infinity };
  let maxErr = 0;
  for (let i = 0; i < normal.count; i += 1) {
    const len = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
    maxErr = Math.max(maxErr, Math.abs(len - 1));
  }
  return { ok: maxErr <= 1e-3, maxErr };
}

function minTriArea(g) {
  const pos = g.getAttribute("position");
  const idx = g.getIndex();
  const total = triCount(g);
  let min = Infinity;
  for (let t = 0; t < total; t += 1) {
    const ia = idx ? idx.getX(t * 3) : t * 3;
    const ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    const ax = pos.getX(ia), ay = pos.getY(ia), az = pos.getZ(ia);
    const bx = pos.getX(ib) - ax, by = pos.getY(ib) - ay, bz = pos.getZ(ib) - az;
    const cx = pos.getX(ic) - ax, cy = pos.getY(ic) - ay, cz = pos.getZ(ic) - az;
    const nx = by * cz - bz * cy;
    const ny = bz * cx - bx * cz;
    const nz = bx * cy - by * cx;
    const area = 0.5 * Math.hypot(nx, ny, nz);
    if (area < min) min = area;
  }
  return min;
}

function bboxDiff(oldG, newG) {
  oldG.computeBoundingBox();
  newG.computeBoundingBox();
  const a = oldG.boundingBox;
  const b = newG.boundingBox;
  const axes = [
    ["min", "x"], ["min", "y"], ["min", "z"],
    ["max", "x"], ["max", "y"], ["max", "z"],
  ];
  let worst = 0;
  let worstAxis = "";
  for (const [side, axis] of axes) {
    const oldSize = Math.max(
      a.max.x - a.min.x,
      a.max.y - a.min.y,
      a.max.z - a.min.z,
    );
    const axisSize = (v) => (axis === "x" ? v.max.x - v.min.x : axis === "y" ? v.max.y - v.min.y : v.max.z - v.min.z);
    const os = axisSize(a);
    const diff = Math.abs(a[side][axis] - b[side][axis]);
    const ratio = os > 1e-9 ? diff / os : diff;
    const abs = diff;
    const score = os > 1e-9 ? ratio : abs;
    if (score > worst) {
      worst = score;
      worstAxis = `${side}.${axis}`;
    }
    if (os <= 1e-9 && abs > 1e-4) return { ok: false, worst: abs, worstAxis: `${side}.${axis}` };
    if (os > 1e-9 && ratio > 0.02) return { ok: false, worst: ratio, worstAxis: `${side}.${axis}` };
  }
  return { ok: true, worst, worstAxis };
}

function faceNormalSet(g) {
  const pos = g.getAttribute("position");
  const idx = g.getIndex();
  const total = triCount(g);
  const set = new Set();
  for (let t = 0; t < total; t += 1) {
    const ia = idx ? idx.getX(t * 3) : t * 3;
    const ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    const ax = pos.getX(ia), ay = pos.getY(ia), az = pos.getZ(ia);
    const bx = pos.getX(ib) - ax, by = pos.getY(ib) - ay, bz = pos.getZ(ib) - az;
    const cx = pos.getX(ic) - ax, cy = pos.getY(ic) - ay, cz = pos.getZ(ic) - az;
    let nx = by * cz - bz * cy;
    let ny = bz * cx - bx * cz;
    let nz = bx * cy - by * cx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) continue;
    nx /= len; ny /= len; nz /= len;
    set.add(`${Math.round(nx * 100) / 100},${Math.round(ny * 100) / 100},${Math.round(nz * 100) / 100}`);
  }
  return set;
}

const BOX_TYPES = ["wall", "trim", "oak", "tile", "concrete", "stucco", "redbrick", "stone", "glass"];
const ATLAS_TYPES = ["ncAd", "ncPrint", "ncTall", "jpRibbon", "jpLogo", "jpType", "jpScreen", "jpBanner"];

const result = {
  scenario: "lodbudget-probe",
  ok: false,
  checks: [],
  lowpoly: {},
  keepLevels: {},
  target: {},
  weights: {},
  constants: {},
};

// ---- 1. lowpoly geometry assertions ----
const lowReport = {};
let lowAllOk = true;
const lowFailures = [];
for (const type of Object.keys(LOWPOLY_TRI)) {
  const batch = { items: [{ i: 0 }] };
  const lowRes = resolveBatchGeometry(type, batch);
  const low = lowRes.geometry;
  const old = resolveGenGeometry(type, batch).geometry;
  const tri = triCount(low);
  const design = LOWPOLY_TRI[type];
  const finite = geomFinite(low);
  const unit = normalsUnit(low);
  const minArea = minTriArea(low);
  const bb = bboxDiff(old, low);
  const row = { tri, design, finite, normalMaxErr: unit.maxErr, minArea, bboxOk: bb.ok, bboxWorst: bb.worst, bboxAxis: bb.worstAxis };
  if (BOX_TYPES.includes(type)) {
    const faces = faceNormalSet(low);
    const need = ["1,0,0", "-1,0,0", "0,1,0", "0,0,1", "0,0,-1"];
    const hasAll = need.every((f) => faces.has(f));
    const missingMinusY = !faces.has("0,-1,0");
    // branch-justification: 探针按几何 type 键枚举 wall 的 R4 6-tri 薄壁断言，非兵种/动作/角色特判
    if (type === "wall") {
      // R6/C1-fix：wall 4 tri = +y 顶面 + 对角竖直大面（同时覆盖 ±x/±z 朝向，薄 x/薄 z 墙均可见）
      const fv = [...faces].map((f) => f.split(",").map(Number));
      const hasTop = fv.some((f) => f[1] === 1);
      const hasDiag = fv.some((f) => Math.abs(f[0]) >= 0.5 && Math.abs(f[2]) >= 0.5);
      row.boxFacesOk = tri === design && hasTop && hasDiag;
    // branch-justification: 探针按几何 type 键枚举 tile/concrete 的 6-tri 顶面盒断言，非兵种/动作/角色特判
    } else if (type === "tile" || type === "concrete") {
      row.boxFacesOk = tri === design && faces.has("0,1,0") && !faces.has("0,-1,0");
    } else {
      row.boxFacesOk = hasAll && missingMinusY && tri === 10;
    }
    if (!row.boxFacesOk) row.boxFaces = [...faces];
  }
  if (ATLAS_TYPES.includes(type)) {
    const uv = low.getAttribute("uv");
    const atlas = low.getAttribute("atlasRect");
    let uvOk = !!uv;
    if (uv) {
      for (let i = 0; i < uv.count; i += 1) {
        const u = uv.getX(i), v = uv.getY(i);
        if (u < -1e-6 || u > 1 + 1e-6 || v < -1e-6 || v > 1 + 1e-6) uvOk = false;
      }
    }
    row.atlasOk = uvOk && !!atlas;
  }
  const typeOk =
    tri > 0 &&
    tri <= design &&
    finite &&
    unit.ok &&
    minArea > 1e-6 &&
    bb.ok &&
    (row.boxFacesOk === undefined || row.boxFacesOk) &&
    (row.atlasOk === undefined || row.atlasOk);
  row.ok = typeOk;
  if (!typeOk) {
    lowAllOk = false;
    lowFailures.push({ type, ...row });
  }
  lowReport[type] = row;
}
result.lowpoly = { count: Object.keys(lowReport).length, failures: lowFailures, byType: lowReport };
check(
  `低模几何全表结构断言（${Object.keys(lowReport).length} 型：tri<=设计 / 无 NaN / 法线单位 / 面积>1e-6 / bbox±2% / box 面集合按类型（wall=顶+对角竖面、tile/concrete=顶面） / atlas UV+atlasRect）`,
  lowAllOk,
  lowFailures,
);

// ---- 1b. lowpoly roof shape/color assertions (solution-lowpoly-roof §4.2) ----
function lpColors(g, ax, ay) {
  const pos = g.getAttribute("position");
  const col = g.getAttribute("color");
  const idx = g.getIndex();
  const n = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  const byArea = new Map();
  let totalArea = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const q = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let t = 0; t < n; t += 1) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    const area = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;
    totalArea += area;
    let hex = "none";
    if (col) hex = ((q(col.getX(i0)) << 16) | (q(col.getY(i0)) << 8) | q(col.getZ(i0))).toString(16).padStart(6, "0");
    byArea.set(hex, (byArea.get(hex) || 0) + area);
  }
  const list = [...byArea.entries()].map(([hex, area]) => ({ hex, area, frac: totalArea > 0 ? area / totalArea : 0 })).sort((x, y) => y.area - x.area);
  return { totalArea, colors: list, unique: list.length };
}
function lpRaster(g, ax, ay, size = 64) {
  const pos = g.getAttribute("position");
  const idx = g.getIndex();
  const n = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  g.computeBoundingBox();
  const bb = g.boundingBox;
  const minX = bb.min.getComponent(ax), maxX = bb.max.getComponent(ax);
  const minY = bb.min.getComponent(ay), maxY = bb.max.getComponent(ay);
  const grid = new Uint8Array(size * size);
  const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let t = 0; t < n; t += 1) {
    for (let k = 0; k < 3; k += 1) P[k].fromBufferAttribute(pos, idx ? idx.getX(t * 3 + k) : t * 3 + k);
    const pts = P.map((v) => ({ x: (v.getComponent(ax) - minX) / Math.max(1e-9, maxX - minX), y: (v.getComponent(ay) - minY) / Math.max(1e-9, maxY - minY) }));
    const d = (pts[1].y - pts[2].y) * (pts[0].x - pts[2].x) + (pts[2].x - pts[1].x) * (pts[0].y - pts[2].y);
    if (Math.abs(d) < 1e-12) continue;
    const minGx = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.x)) * size));
    const maxGx = Math.min(size - 1, Math.floor(Math.max(...pts.map((p) => p.x)) * size));
    const minGy = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.y)) * size));
    const maxGy = Math.min(size - 1, Math.floor(Math.max(...pts.map((p) => p.y)) * size));
    for (let gy = minGy; gy <= maxGy; gy += 1) for (let gx = minGx; gx <= maxGx; gx += 1) {
      const x = (gx + 0.5) / size, y = (gy + 0.5) / size;
      const w0 = ((pts[1].y - pts[2].y) * (x - pts[2].x) + (pts[2].x - pts[1].x) * (y - pts[2].y)) / d;
      const w1 = ((pts[2].y - pts[0].y) * (x - pts[2].x) + (pts[0].x - pts[2].x) * (y - pts[2].y)) / d;
      const w2 = 1 - w0 - w1;
      if (w0 >= -0.001 && w1 >= -0.001 && w2 >= -0.001) grid[gy * size + gx] = 1;
    }
  }
  return grid;
}
function lpIou(a, b) {
  let inter = 0, union = 0;
  for (let i = 0; i < a.length; i += 1) { if (a[i] && b[i]) inter += 1; if (a[i] || b[i]) union += 1; }
  return union > 0 ? inter / union : 0;
}
function lpHighest(g) {
  const pos = g.getAttribute("position");
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i += 1) if (pos.getY(i) > maxY) maxY = pos.getY(i);
  let best = null;
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    if (y >= maxY - 0.02) {
      const p = [pos.getX(i), y, pos.getZ(i)];
      if (!best || Math.hypot(p[0], p[2]) < Math.hypot(best[0], best[2])) best = p;
    }
  }
  return { maxY, point: best };
}
function lpRgb(hex) {
  const n = parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function lpDeltaRgb(a, b) {
  const x = lpRgb(a), y = lpRgb(b);
  return Math.max(Math.abs(x[0] - y[0]), Math.abs(x[1] - y[1]), Math.abs(x[2] - y[2]));
}
const roofTypes = ["hip", "gable", "canopy", "canopyL", "canopyR", "chochin", "torii", "snowPeak"];
const roofReport = {};
let roofAllOk = true;
for (const type of roofTypes) {
  const batch = { items: [{ i: 0 }] };
  const low = resolveBatchGeometry(type, batch).geometry;
  const old = resolveGenGeometry(type, batch).geometry;
  const oldC = lpColors(old);
  const lowC = lpColors(low);
  const oldMain = oldC.colors[0];
  const lowMain = lowC.colors[0];
  const mainOk = !!oldMain && !!lowMain && (lowMain.hex === oldMain.hex || lpDeltaRgb(lowMain.hex, oldMain.hex) <= 32);
  const top6 = oldC.colors.slice(0, 6).map((c) => c.hex);
  const bucket = (colors) => {
    const m = new Map();
    let sum = 0;
    for (const c of colors) { const k = top6.includes(c.hex) ? c.hex : "other"; m.set(k, (m.get(k) || 0) + c.area); sum += c.area; }
    return { m, sum };
  };
  const oldB = bucket(oldC.colors), lowB = bucket(lowC.colors);
  const keys = [...new Set([...oldB.m.keys(), ...lowB.m.keys()])];
  let l1 = 0;
  for (const k of keys) l1 += Math.abs((lowB.m.get(k) || 0) / Math.max(1e-9, lowB.sum) - (oldB.m.get(k) || 0) / Math.max(1e-9, oldB.sum));
  const top2 = oldC.colors.slice(0, 2).map((c) => c.hex);
  const lowTopOld = oldC.colors.find((c) => c.hex === lowMain?.hex);
  const top1AltOk = !!lowMain && top2.includes(lowMain.hex) && !!lowTopOld && Math.abs(lowMain.frac - lowTopOld.frac) <= 0.25;
  // branch-justification: 探针逐类型断言表按几何 type 字符串枚举（hip/canopy/chochin/torii）分派，非兵种/动作/角色特判
  const histOk = type === "hip" ? l1 <= 0.25 : l1 <= 0.25 || top1AltOk;
  const orange = lowC.colors.find((c) => c.hex === "e98019")?.frac ?? 0;
  const redChochin = (lowC.colors.find((c) => c.hex === "dc0a05")?.frac ?? 0) + (lowC.colors.find((c) => c.hex === "ed1207")?.frac ?? 0);
  const redTorii = lowC.colors.find((c) => c.hex === "ad0e06")?.frac ?? 0;
  // branch-justification: 探针逐类型断言表按几何 type 字符串枚举（hip/canopy/chochin/torii）分派，非兵种/动作/角色特判
  const typeSpecificOk =
    type === "hip" || type.startsWith("canopy")
      ? orange <= 0.1
      : type === "chochin"
        ? redChochin >= 0.4
        : type === "torii"
          ? redTorii >= 0.4 && orange >= 0.15
          : true;
  const row = {
    oldMain: oldMain?.hex, lowMain: lowMain?.hex, mainOk,
    uniqueOk: lowC.unique <= oldC.unique,
    l1: Number(l1.toFixed(4)), top1AltOk, histOk,
    orange: Number(orange.toFixed(4)), redChochin: Number(redChochin.toFixed(4)), redTorii: Number(redTorii.toFixed(4)),
    typeSpecificOk,
    areaRatio: Number((lowC.totalArea / oldC.totalArea).toFixed(4)),
  };
  let ok = mainOk && row.uniqueOk && histOk && typeSpecificOk;
  // branch-justification: 探针逐类型断言表按几何 type 字符串枚举分派，非兵种/动作/角色特判
  if (type === "hip") {
    const hi = lpHighest(low);
    const apexDist = hi.point ? Math.hypot(hi.point[0], hi.point[1] - 1.036, hi.point[2]) : 999;
    const iouXY = lpIou(lpRaster(old, 0, 1), lpRaster(low, 0, 1));
    const iouZY = lpIou(lpRaster(old, 2, 1), lpRaster(low, 2, 1));
    const pos = low.getAttribute("position");
    const norm = low.getAttribute("normal");
    const idx = low.getIndex();
    const nt = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    let minNy = Infinity;
    for (let t = 0; t < nt; t += 1) {
      const i = idx ? idx.getX(t * 3) : t * 3;
      minNy = Math.min(minNy, norm.getY(i));
    }
    const areaOk = row.areaRatio >= 0.7 && row.areaRatio <= 1.3;
    const shapeOk = apexDist <= 0.02 && iouXY >= 0.75 && iouZY >= 0.75 && areaOk && minNy > 0.5;
    row.apexDist = Number(apexDist.toFixed(4));
    row.iouXY = Number(iouXY.toFixed(4));
    row.iouZY = Number(iouZY.toFixed(4));
    row.minNy = Number(minNy.toFixed(4));
    row.shapeOk = shapeOk;
    ok = ok && shapeOk;
  }
  row.ok = ok;
  if (!ok) roofAllOk = false;
  roofReport[type] = row;
}
result.lowpolyRoof = roofReport;
const compressedTypes = ["shade", "jpDrum", "ncTube", "belfry", "pavilion", "florist", "pendant"];
const compressedReport = {};
let compressedOk = true;
for (const type of compressedTypes) {
  const batch = { type, items: [{ i: 0 }] };
  const low = resolveBatchGeometry(type, batch).geometry;
  const old = resolveGenGeometry(type, batch).geometry;
  const iouXY = lpIou(lpRaster(old, 0, 1), lpRaster(low, 0, 1));
  const iouZY = lpIou(lpRaster(old, 2, 1), lpRaster(low, 2, 1));
  const iouXZ = lpIou(lpRaster(old, 0, 2), lpRaster(low, 0, 2));
  const lowA = lpColors(low).totalArea, oldA = lpColors(old).totalArea;
  const areaRatio = oldA > 0 ? lowA / oldA : 0;
  const bestIou = Math.max(iouXY, iouZY, iouXZ);
  const iouCount = [iouXY, iouZY, iouXZ].filter((v) => v >= 0.25).length;
  // branch-justification: 探针按几何 type 枚举扁平/筒体代理（shade/jpDrum/ncTube）允许轴视退化，非兵种/动作/角色特判
  const flatOrTube = type === "shade" || type === "jpDrum" || type === "ncTube";
  const bbOk = bboxDiff(old, low).ok;
  const ok = areaRatio >= 0.08 && areaRatio <= 2.0 && bestIou >= 0.25 && (iouCount >= 2 || (flatOrTube && bbOk));
  if (!ok) compressedOk = false;
  compressedReport[type] = { areaRatio: Number(areaRatio.toFixed(3)), iouXY: Number(iouXY.toFixed(3)), iouZY: Number(iouZY.toFixed(3)), iouXZ: Number(iouXZ.toFixed(3)), bestIou: Number(bestIou.toFixed(3)), iouCount, flatOrTube, bboxOk: bbOk, ok };
}
result.lowpolyCompressed = compressedReport;
check(
  "R6 压缩地标/道具 proxy 保形断言（shade/jpDrum/ncTube/belfry/pavilion/florist/pendant：面积比 0.08..2.0、最大 IoU>=0.25 且至少两视 IoU>=0.25 或扁平/筒体 bbox±2%）",
  compressedOk,
  compressedReport,
);
check(
  "8 类 E5 屋顶（hip/gable/canopy*/chochin/torii/snowPeak）形状/颜色/直方图断言（hip apex<=0.02/IoU>=0.75/面积比0.7..1.3/ny>0.5；orange<=10%/chochin红>=40%/torii红>=40%橙>=15%）",
  roofAllOk,
  roofReport,
);

// ---- 1c. 原始高模部件保留（R5）：旧 gen resolver 仍可解析，lowpoly 只是叠加 resolution ----
const oldGenKeep = ["hip", "gable", "canopy", "chochin", "torii", "snowPeak"].map((type) => {
  const g = resolveGenGeometry(type, { type, items: [{ i: 0 }] }).geometry;
  const idx = g.getIndex();
  return { type, tris: idx ? Math.floor(idx.count / 3) : Math.floor(g.getAttribute("position").count / 3) };
});
const oldGenKeepOk =
  // branch-justification: 探针断言按旧几何 type 键 hip 查 400 tri，非兵种/动作/角色特判
  oldGenKeep.find((x) => x.type === "hip")?.tris === 400 &&
  oldGenKeep.every((x) => x.tris > 0) &&
  LOWPOLY_TRI.hip === 48;
check(
  "原始高模部件保留可解析（R5）：resolveGenGeometry hip=400 等旧 tri 仍在；lowpoly 仅叠加 resolution（LOWPOLY_TRI.hip=48）",
  oldGenKeepOk,
  oldGenKeep,
);

// ---- 2. keep-level ----
const keepSizes = K7_LOD_KEEP_LEVELS.map((s) => s.size);
const blk = { x: 0, z: 0, floors: 4 };
const ext = (kind, y = 0) => ({ kind, x: 9, y, z: 0 });
const keepCases = {
  wall: k7LodKeepLevelOf(ext("wall"), blk, "wall", { m: { elements: [] } }),
  pane: k7LodKeepLevelOf(ext("pane"), blk, "pane", { m: { elements: [] } }),
  trimLow: k7LodKeepLevelOf(ext("trim", 0), blk, "trim", { m: { elements: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] } }),
  trimHigh: k7LodKeepLevelOf(ext("trim", 3 * FLOOR_H), blk, "trim", { m: { elements: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3 * FLOOR_H] } }),
  sign: k7LodKeepLevelOf(ext("sign"), blk, "sign", { m: { elements: [] } }),
  shopSigns: k7LodKeepLevelOf(ext("shopSigns"), blk, "shopSigns", { m: { elements: [] } }),
  shade: k7LodKeepLevelOf(ext("shade"), blk, "shade", { m: { elements: [] } }),
  slab: k7LodKeepLevelOf({ kind: "slab", x: 9, y: 0, z: 0 }, blk, "tile", { m: { elements: [] } }),
  interiorWall: k7LodKeepLevelOf({ kind: "wall", x: 0, y: 0, z: 0 }, blk, "wall", { m: { elements: [] } }),
};
const keepOk =
  JSON.stringify(keepSizes) === JSON.stringify([0, 36, 33, 25]) &&
  K7_HOST_MAX_TIER === 3 &&
  K7_HOST_TIER_COUNT === 4 &&
  JSON.stringify(keepCases) ===
    JSON.stringify({ wall: 3, pane: 2, trimLow: 1, trimHigh: 0, sign: 1, shopSigns: 1, shade: 3, slab: 0, interiorWall: 0 });
result.keepLevels = { sizes: keepSizes, maxTier: K7_HOST_MAX_TIER, tiers: K7_HOST_TIER_COUNT, cases: keepCases };
check("keep-level 4 组 [0,36,33,25] + trim y>=3*FLOOR_H→0 + 非外观/slab→0 + K7_HOST_MAX_TIER=3/COUNT=4", keepOk, result.keepLevels);

// ---- 3. target building real build ----
const shared = createGenSharedAssets(true);
function makeBlockForSpec(spec) {
  const group = new THREE.Group();
  const key = `b:${spec.col},${spec.row}`;
  const lodId = lodExtIdOf(spec.col, spec.row);
  const { city } = createGenCity(group, spec.district, { shared });
  const base = makeK7Block({
    x: spec.x, z: spec.z, floors: spec.floors, kind: kindForSpec(spec),
    retail: spec.retail, traditional: spec.traditional, style: spec.style, variant: spec.variant, design: spec.design,
  });
  const block = { ...base, parts: base.parts, __k7LodId: lodId, __k7Key: key, __k7BatchItems: {} };
  applyWorldFields(block, spec);
  runGenBuilding(city, spec, block);
  const batchItems = {};
  for (const part of block.parts) {
    for (const item of part.items ?? []) {
      const itemType = item.b?.type;
      item.__k7LodLevel = k7LodKeepLevelOf(part, block, itemType, item);
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
      if (typeof itemType === "string" && itemType.length > 0) {
        (batchItems[itemType] ||= []).push(item);
      }
    }
  }
  block.__k7BatchItems = batchItems;
  return { block, city, group, key, lodId };
}

function buildTierMesh(spec, tier) {
  const group = new THREE.Group();
  const key = `b:${spec.col},${spec.row}`;
  const lodId = lodExtIdOf(spec.col, spec.row);
  const { city } = createGenCity(group, spec.district, { shared });
  const base = makeK7Block({
    x: spec.x, z: spec.z, floors: spec.floors, kind: kindForSpec(spec),
    retail: spec.retail, traditional: spec.traditional, style: spec.style, variant: spec.variant, design: spec.design,
  });
  const block = { ...base, parts: base.parts, __k7LodId: lodId, __k7Key: key, __k7BatchItems: {} };
  applyWorldFields(block, spec);
  runGenBuilding(city, spec, block);
  const batchItems = {};
  for (const part of block.parts) {
    for (const item of part.items ?? []) {
      const itemType = item.b?.type;
      item.__k7LodLevel = k7LodKeepLevelOf(part, block, itemType, item);
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
      if (typeof itemType === "string" && itemType.length > 0) {
        (batchItems[itemType] ||= []).push(item);
      }
    }
  }
  block.__k7BatchItems = batchItems;
  mergeK7Batches(city);
  const dead = collectDeadItems(city);
  const owned = new Set();
  const lod = {
    blocks: [block],
    tierOf: (id) => (id === lodId ? tier : L3_LOD_NONE),
    visibleOf: (id) => id === lodId,
  };
  for (const bk of Object.keys(city.batches)) packBatchMesh(city, group, bk, owned, dead, lod);
  let tris = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    const tri = triCount(o.geometry);
    tris += tri * (o.isInstancedMesh ? o.count : 1);
  });
  return { group, tris, block };
}

function groupBBox(group) {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    g.computeBoundingBox();
    const gb = g.boundingBox;
    if (!gb) return;
    const corners = [
      [gb.min.x, gb.min.y, gb.min.z], [gb.min.x, gb.min.y, gb.max.z],
      [gb.min.x, gb.max.y, gb.min.z], [gb.min.x, gb.max.y, gb.max.z],
      [gb.max.x, gb.min.y, gb.min.z], [gb.max.x, gb.min.y, gb.max.z],
      [gb.max.x, gb.max.y, gb.min.z], [gb.max.x, gb.max.y, gb.max.z],
    ];
    const count = o.isInstancedMesh ? o.count : 1;
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i += 1) {
      if (o.isInstancedMesh) {
        o.getMatrixAt(i, m);
        m.premultiply(o.matrixWorld);
      } else {
        m.copy(o.matrixWorld);
      }
      for (const c of corners) {
        v.set(c[0], c[1], c[2]).applyMatrix4(m);
        box.expandByPoint(v);
      }
    }
  });
  return box;
}

function itemBBox(block, tier, allowedTypes) {
  const box = new THREE.Box3();
  const m4 = new THREE.Matrix4();
  const v = new THREE.Vector3();
  for (const part of block.parts) {
    for (const item of part.items ?? []) {
      const type = item.b?.type;
      if (!type || (allowedTypes && !allowedTypes.has(type))) continue;
      if (tier > 0 && (item.__k7LodLevel ?? 0) < tier) continue;
      const g = resolveBatchGeometry(type, { items: [{ i: 0 }] }).geometry;
      g.computeBoundingBox();
      const gb = g.boundingBox;
      if (!gb) continue;
      m4.fromArray(item.m?.elements || new Array(16).fill(0));
      for (const cx of [gb.min.x, gb.max.x]) {
        for (const cy of [gb.min.y, gb.max.y]) {
          for (const cz of [gb.min.z, gb.max.z]) {
            v.set(cx, cy, cz).applyMatrix4(m4);
            box.expandByPoint(v);
          }
        }
      }
    }
  }
  return box;
}

function footprintIou(a, b) {
  const ix = Math.max(0, Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x));
  const iz = Math.max(0, Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z));
  const inter = ix * iz;
  const areaA = (a.max.x - a.min.x) * (a.max.z - a.min.z);
  const areaB = (b.max.x - b.min.x) * (b.max.z - b.min.z);
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

const targetSpec = windowBlockSpecAt(LAYOUT_SEED, 1541, 1560);
const targetTris = [];
const targetTypes = [];
const targetBBox = [];
let tier0Block = null;
let tier3Block = null;
for (let tier = 0; tier <= K7_HOST_MAX_TIER; tier += 1) {
  const built = buildTierMesh(targetSpec, tier);
  targetTris.push(built.tris);
  if (tier === 0) tier0Block = built.block;
  if (tier === 3) tier3Block = built.block;
  const kept = {};
  for (const [type, items] of Object.entries(built.block.__k7BatchItems)) {
    for (const item of items) {
      if (tier === 0 || (item.__k7LodLevel ?? 0) >= tier) kept[type] = (kept[type] || 0) + 1;
    }
  }
  targetTypes.push(kept);
  const bb = groupBBox(built.group);
  targetBBox.push({ min: bb.min.clone(), max: bb.max.clone(), size: [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z] });
}

function aggregateTriFor(spec) {
  const key = `b:${spec.col},${spec.row}`;
  const extId = lodExtIdOf(spec.col, spec.row);
  const scene = new THREE.Scene();
  const agg = new AggregateLayer(scene);
  const building = { key, worldCol: spec.col, worldRow: spec.row, x: spec.x, z: spec.z, floors: spec.floors, district: spec.district };
  const source = { forEachBuilding(_sx, _sz, visit) { visit(building); } };
  const index = new L3LodIndex(source);
  index.addSector(0, 0);
  const dense = index.denseIndexOfExt(extId);
  const tier = L3_LOD_BANDS.length - 1;
  index.tier[dense] = tier;
  const visibleIndices = new Uint32Array(1);
  visibleIndices[0] = extId;
  const result = {
    selectionVersion: 1,
    visibilityVersion: 1,
    visibleTierVersion: new Int32Array(L3_LOD_BANDS.length).fill(1),
    selectedByTier: new Int32Array(L3_LOD_BANDS.length),
    visibleByTier: new Int32Array(L3_LOD_BANDS.length),
    visibleIndices,
    visibleCount: 1,
    triUsedByTier: new Int32Array(L3_LOD_BANDS.length),
    ledgerRevision: 0,
    stats: {},
  };
  result.selectedByTier[tier] = 1;
  result.visibleByTier[tier] = 1;
  agg.applyLod(result, index, 0, null, LAYOUT_SEED);
  return agg.stats().triangles;
}
const aggregateTri = aggregateTriFor(targetSpec);
targetTris.push(aggregateTri);

const shell9 = new Set(K7_LOD_KEEP_LEVELS[3]);
const tier3Types = Object.keys(targetTypes[3]);
const tier3ShellOk = tier3Types.length > 0 && tier3Types.every((t) => shell9.has(t)) && (targetTypes[3].wall ?? 0) > 0 && (targetTypes[3].hip ?? 0) > 0;
const b0 = targetBBox[0].size;
const b3 = targetBBox[3].size;
const bboxRel = Math.max(...b0.map((v, i) => Math.abs(v - b3[i]) / Math.max(v, 1e-6)));
const shellBox0 = itemBBox(tier0Block, 0, shell9);
const shellBox3 = itemBBox(tier3Block, 3, null);
const shellSize0 = [shellBox0.max.x - shellBox0.min.x, shellBox0.max.y - shellBox0.min.y, shellBox0.max.z - shellBox0.min.z];
const shellSize3 = [shellBox3.max.x - shellBox3.min.x, shellBox3.max.y - shellBox3.min.y, shellBox3.max.z - shellBox3.min.z];
const shellRel = Math.max(...shellSize0.map((v, i) => Math.abs(v - shellSize3[i]) / Math.max(v, 1e-6)));
const iouFull = footprintIou(targetBBox[0], targetBBox[3]);
result.target = {
  key: "b:1541,1560",
  floors: targetSpec.floors,
  district: targetSpec.district,
  tris: targetTris,
  caps: L3_LOD_BANDS.map((b) => b.triTarget),
  keptTypes: targetTypes,
  tier3ShellOk,
  bbox: {
    tier0Full: b0,
    tier3: b3,
    fullMaxRelDiff: bboxRel,
    tier0Shell: shellSize0,
    shellMaxRelDiff: shellRel,
    footprintIouFull: iouFull,
  },
};
check(
  `目标楼实建 tri：tier0=${targetTris[0]}<=10000 / tier1=${targetTris[1]}<=5000 / tier2=${targetTris[2]}<=2500 / tier3=${targetTris[3]}<=1000 / tier4=${targetTris[4]}===12`,
  targetTris[0] <= 10000 &&
    targetTris[1] <= 5000 &&
    targetTris[2] <= 2500 &&
    targetTris[3] <= 1000 &&
    targetTris[4] === 12 &&
    targetTris[0] > targetTris[1] &&
    targetTris[1] > targetTris[2] &&
    targetTris[2] > targetTris[3],
  { tris: targetTris, caps: L3_LOD_BANDS.map((b) => b.triTarget) },
);
check(
  `tier3 只保留 shell 9 型（实留 type=${tier3Types.join(",")}；wall=${targetTypes[3].wall ?? 0} hip=${targetTypes[3].hip ?? 0}）+ wall/hip 轮廓高度占地差 ${(shellRel * 100).toFixed(2)}%<=1% + 整楼 footprint IoU=${iouFull.toFixed(3)}>=0.80`,
  tier3ShellOk && shellRel <= 0.01 && iouFull >= 0.8,
  {
    tier3Types,
    tier3Counts: targetTypes[3],
    shellSize0,
    shellSize3,
    shellRel,
    bbox: { tier0Full: b0, tier3: b3, fullMaxRelDiff: bboxRel, footprintIouFull: iouFull },
  },
);

// no k7-mid file / references in bundle & sources
const midFileGone = !fs.existsSync(path.join(demoRoot, "src/render/k7MidLayer.ts"));
const bundleTxt = fs.existsSync(path.join(demoRoot, "dist/bundle.js"))
  ? fs.readFileSync(path.join(demoRoot, "dist/bundle.js"), "utf8")
  : "";
const mainSrc = fs.readFileSync(path.join(demoRoot, "src/main.ts"), "utf8");
const switchSrc = fs.readFileSync(path.join(demoRoot, "src/lodSwitch.ts"), "utf8");
const midGone = midFileGone && !bundleTxt.includes("k7-mid-") && !mainSrc.includes("K7MidLayer") && !switchSrc.includes("K7MidLayer") && !switchSrc.includes("LOD_WEIGHT") && !switchSrc.includes("L3_LOD_TOTAL_TRI_BUDGET") && !switchSrc.includes("planLodSelection");
check("k7MidLayer 删除且 bundle 无 k7-mid-*；lodSwitch 不接 960k/权重/预算", midGone, { midFileGone, bundleMid: bundleTxt.includes("k7-mid-") });

// ---- 4. weight sampling (bay/sakura/neon x floors 1..11) ----
const groups = new Map();
for (let col = 600; col < 2400; col += 5) {
  for (let row = 600; row < 2400; row += 5) {
    const spec = windowBlockSpecAt(LAYOUT_SEED, col, row);
    if (!spec) continue;
    const key = `${spec.district}:${spec.floors}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(spec);
  }
}
function geoTri(type) {
  if (LOWPOLY_TRI[type] !== undefined) return LOWPOLY_TRI[type];
  return triCount(resolveGenGeometry(type, { items: [] }).geometry);
}
function tiersOfBlock(block) {
  const tris = [0, 0, 0, 0];
  for (const part of block.parts) {
    for (const item of part.items ?? []) {
      const type = item.b?.type;
// branch-justification: 几何/物品低模注册表按 type 字符串键查表分派（离散资源键，非兵种/动作/角色特判），各 type 拓扑不同必须字面量分支
      if (typeof type !== "string" || !type) continue;
      const t = geoTri(type);
      tris[0] += t;
      if ((item.__k7LodLevel ?? 0) >= 1) tris[1] += t;
      if ((item.__k7LodLevel ?? 0) >= 2) tris[2] += t;
      if ((item.__k7LodLevel ?? 0) >= 3) tris[3] += t;
    }
  }
  return tris;
}
const K = Number(process.env.SAMPLE_K || 10);
const maxByFloor = {};
let sampled = 0;
const sampleDetails = {};
for (const [key, list] of [...groups.entries()].sort()) {
  const [district, flStr] = key.split(":");
  const floors = Number(flStr);
  const fk = Math.min(10, Math.max(1, floors));
  const picked = [];
  for (let i = 0; i < K && list.length > 0; i += 1) {
    const idx = Math.min(list.length - 1, Math.floor(((i + 0.5) / K) * list.length));
    picked.push(list[idx]);
  }
  let localMax = [0, 0, 0, 0];
  for (const spec of picked) {
    const { block } = makeBlockForSpec(spec);
    const r = tiersOfBlock(block);
    sampled += 1;
    for (let t = 0; t < 4; t += 1) if (r[t] > localMax[t]) localMax[t] = r[t];
  }
  sampleDetails[key] = localMax;
  const fm = maxByFloor[fk] || [0, 0, 0, 0];
  for (let t = 0; t < 4; t += 1) if (localMax[t] > fm[t]) fm[t] = localMax[t];
  maxByFloor[fk] = fm;
}
// P0 1500m 圆盘全量采样（1024 栋），与 district K=10 样本合并取 max
{
  const data = getWorldData(LAYOUT_SEED);
  const cx = 0, cz = 688, R = 1500;
  const discSpecs = [];
  forEachBuildingInRect(data, { minX: cx - R, minZ: cz - R, maxX: cx + R, maxZ: cz + R }, (rec) => {
    if (rec.lot !== "building") return;
    if (Math.hypot(rec.x - cx, rec.z - cz) > R) return;
    const spec = windowBlockSpecAt(LAYOUT_SEED, rec.worldCol, rec.worldRow);
    if (spec) discSpecs.push(spec);
  });
  for (const spec of discSpecs) {
    const { block } = makeBlockForSpec(spec);
    const r = tiersOfBlock(block);
    sampled += 1;
    const fk = Math.min(10, Math.max(1, spec.floors));
    const fm = maxByFloor[fk] || [0, 0, 0, 0];
    for (let t = 0; t < 4; t += 1) if (r[t] > fm[t]) fm[t] = r[t];
    maxByFloor[fk] = fm;
  }
  sampleDetails["disc1500"] = { count: discSpecs.length };
}
const weightTables = [LOD_WEIGHT_BY_FLOORS_T0, LOD_WEIGHT_BY_FLOORS_T1, LOD_WEIGHT_BY_FLOORS_T2, LOD_WEIGHT_BY_FLOORS_T3];
const weightChecks = [];
for (let f = 1; f <= 10; f += 1) {
  const fm = maxByFloor[f] || [0, 0, 0, 0];
  const ws = weightTables.map((arr) => arr[f]);
  const positive = ws.every((w) => w > 0);
  const ordered = ws[0] > ws[1] && ws[1] > ws[2] && ws[2] > ws[3];
  // R4：几何减面后权重表按约束保持不动（lodPlan.ts 禁改），权重为保守上界：只要求 weight>=max
  const bounded = ws.every((w, t) => w >= fm[t]);
  weightChecks.push({ f, max: fm, weights: ws, positive, ordered, bounded });
}
const weightsOk = weightChecks.every((r) => r.positive && r.ordered && r.bounded) && sampled > 0;
result.weights = { sampled, K, maxByFloor, tables: { T0: [...LOD_WEIGHT_BY_FLOORS_T0], T1: [...LOD_WEIGHT_BY_FLOORS_T1], T2: [...LOD_WEIGHT_BY_FLOORS_T2], T3: [...LOD_WEIGHT_BY_FLOORS_T3] }, checks: weightChecks };
check(
  `权重全城采样 ${sampled} 栋（bay/sakura/neon × floors 1..11 K=${K} + P0 1500m 圆盘 1024 栋）：f1..f10 全 >0、T0>T1>T2>T3、weight>=max（R4 几何减面后保守上界）`,
  weightsOk,
  weightChecks.filter((r) => !(r.positive && r.ordered && r.bounded)),
);

// ---- 5. bands / constants ----
const bandsOk =
  L3_LOD_BANDS.length === 5 &&
  L3_LOD_OFF === 5 &&
  JSON.stringify(L3_LOD_BANDS.map((b) => b.radiusM)) === JSON.stringify([150, 300, 600, 1000, 3256]) &&
  JSON.stringify(L3_LOD_BANDS.map((b) => b.hystM)) === JSON.stringify([24, 40, 60, 96, 256]) &&
  JSON.stringify(L3_LOD_BANDS.map((b) => b.triTarget)) === JSON.stringify([10000, 5000, 2500, 1000, 12]) &&
  L3_LOD_MAX_REACH >= 4530 &&
  L3_LOD_TOTAL_TRI_BUDGET === 1_000_000 &&
  L3_LOD_OVERHEAD_BUDGET === 40_000 &&
  L3_LOD_SELECT_TRI_BUDGET === 960_000;
result.constants = {
  bands: L3_LOD_BANDS,
  off: L3_LOD_OFF,
  maxReach: L3_LOD_MAX_REACH,
  totalBudget: L3_LOD_TOTAL_TRI_BUDGET,
  overheadBudget: L3_LOD_OVERHEAD_BUDGET,
  selectBudget: L3_LOD_SELECT_TRI_BUDGET,
};
check(
  "5 档表 radius/hyst/cap + L3_LOD_OFF=5 + MAX_REACH>=4530 + 主城预算 1M/40k/960k 保留",
  bandsOk,
  result.constants,
);

console.warn = origWarn;
result.checks = checks;
result.ok = checks.every((c) => c.ok);
const outDir = path.join(demoRoot, "out");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "report-lodbudget-real.json");
fs.writeFileSync(outFile, JSON.stringify(result, null, 2), "utf8");
console.log(`lodbudget-probe: ${checks.filter((c) => c.ok).length}/${checks.length} ok=${result.ok}`);
console.log(`report: ${outFile}`);
process.exit(result.ok ? 0 : 1);
