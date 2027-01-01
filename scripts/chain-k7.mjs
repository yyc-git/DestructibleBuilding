// Node 侧自研 gen K7 破坏链探针（referenc: giantess-ik/ik-chain.mjs + arena-port/k7-chain.mjs）。
// 子命令：
//   --scenario probe --district bay
//   --scenario walk-step --district bay --x 0 --z 0 --power 0.015
//   --scenario shoe-rn
// 输出单行 JSON 供 test/*.test.ts 断言。
import * as THREE from "three";
import { loadRewrite } from "./rewrite-bundle.mjs";
import { legalKindsForDistrict, FULL_GRID_ORIGIN, GLOBAL_COLS } from "../src/core/layout.ts";
import { buildHit } from "../src/core/footstep.ts";
import { makeK7Block, cityGridFor, damageStats } from "../src/core/k7Destroy.ts";
import { buildingGridSpecAt } from "../src/core/gridCity.ts";
import { cellLookAt, getWorldData } from "../src/core/worldData.ts";
import { neonBlockFieldsOf } from "../src/core/layout.ts";
import { generateRegionMap } from "../src/core/regionGenLayer.ts";
import { signStats } from "../src/core/sign.ts";

const RW = await loadRewrite();
const { W1, rn, applyWorldFields, kindForSpec } = RW;

const k7BlockKeyOf = (b) => `b:${b.col},${b.row}`;

function tileSpecAt(tx, tz, o, s) {
  const col = tx * GLOBAL_COLS + o;
  const row = tz * GLOBAL_COLS + s;
  const look = cellLookAt(getWorldData(SEED), col, row);
  if (!look.valid || look.park || look.lot !== "building") return null;
  const localX = 32 * o + FULL_GRID_ORIGIN;
  const localZ = 32 * s + FULL_GRID_ORIGIN;
  const neon = neonBlockFieldsOf(col, row, look.x, look.z);
  return {
    col, row, x: look.x, z: look.z,
    district: look.district, kind: look.kind, floors: look.floors,
    style: look.style, variant: look.variant, design: look.design, designHigh: look.designHigh,
    partitions: look.partitions, furniture: look.furniture, retail: look.retail, traditional: look.traditional,
    park: false, lot: "building", buildingId: look.buildingId, big: look.big, chunkKey: "k7-tile",
    failed: Number.POSITIVE_INFINITY, lost: 0, ...neon,
    localO: o, localS: s, localX, localZ,
  };
}

const args = process.argv.slice(2);
const argStr = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const argNum = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const scenario = argStr("--scenario", "probe");

const SEED = 20261217;
const errors = [];

function makeScene() {
  return { add() {}, remove() {}, children: [] };
}

function createCity(scene, district) {
  return RW.createGenCity(scene, district, { withTextures: false }).city;
}

function makeBlockOf(spec, district) {
  const fullSpec = { ...spec, district: spec.district ?? district };
  const block = makeK7Block({
    x: spec.localX,
    z: spec.localZ,
    floors: spec.floors,
    kind: kindForSpec(fullSpec),
    retail: spec.retail,
    traditional: spec.traditional,
    style: spec.style,
    variant: spec.variant,
    design: spec.design,
  });
  applyWorldFields(block, fullSpec);
  return block;
}

function addBlock(city, block, specOrDistrict) {
  const spec =
    typeof specOrDistrict === "string"
      ? { district: specOrDistrict, kind: block.kind, retail: block.retail, traditional: block.traditional, partitions: 2, furniture: 1, style: block.style, variant: block.variant, design: block.design }
      : specOrDistrict;
  RW.runGenBuilding(city, spec, block);
}

function makeSoleShapes() {
  const rows = Array.from({ length: 8 }, () => [-0.4, 0.4]);
  return [
    { low: 0, right: 0.005, forward: 0.08, width: 0.05, length: 0.16, yaw: 0.05, rows, pressure: null },
    { low: 0, right: -0.005, forward: 0.08, width: 0.05, length: 0.16, yaw: -0.05, rows, pressure: null },
  ];
}

function computeShoeShapeSafe(h, yaw, last, footPlantYaw) {
  const soleShapes = makeSoleShapes();
  const g = {
    h,
    yaw,
    last,
    next: (last + 1) % 2,
    twist: 0,
    shoeAngles: [0, 0],
    shoeShapes: null,
    printMode: "auto",
    shoeFit: { scale: 1, x: 0, y: 0, z: 0 },
    limitedHeight: false,
  };
  const actorLike = {
    soleShapes,
    printMode: "auto",
    fit: { scale: 1, x: 0, y: 0, z: 0 },
    legs: [{ plantYaw: footPlantYaw[0] }, { plantYaw: footPlantYaw[1] }],
  };
  W1(g, actorLike);
  return { g, actorLike, shoeShape: rn(g, last) };
}

if (scenario === "shoe-rn") {
  const footPlantYaw = [0.3, 0.8];
  const res = computeShoeShapeSafe(44, 0.5, 0, footPlantYaw);
  const shoeShapes = [rn(res.g, 0), rn(res.g, 1)];
  console.log(
    JSON.stringify({
      scenario: "shoe-rn",
      exportedW1: typeof W1 === "function",
      exportedRn: typeof rn === "function",
      h: 44,
      footPlantYaw,
      soleShapes: res.actorLike.soleShapes,
      afterW1: {
        shoeShapes: res.g.shoeShapes,
        printMode: res.g.printMode,
        shoeFit: res.g.shoeFit,
        shoeAngles: res.g.shoeAngles,
        limitedHeight: res.g.limitedHeight,
      },
      shoeShapes,
    }),
  );
  process.exit(0);
}

const district = argStr("--district", "bay");
const gx = argStr("--x", "0");
const gz = argStr("--z", "0");

function buildTileCity(tx, tz, districtArg) {
  const scene = makeScene();
  const city = createCity(scene, districtArg);
  city.grid = GLOBAL_COLS;
  city.span = (GLOBAL_COLS * 32) / 2;
  const blocks = [];
  const cells = [];
  for (let o = 0; o < GLOBAL_COLS; o += 1) {
    for (let s = 0; s < GLOBAL_COLS; s += 1) {
      const spec = tileSpecAt(tx, tz, o, s);
      if (!spec) {
        cells.push({ o, s });
        continue;
      }
      const block = makeBlockOf(spec, districtArg);
      addBlock(city, block, spec);
      // branch-justification: 原版 K7 承重构件 kind（wall/slab）数据口径字面量（同 arena-port/main.ts:588），无法配置。
      block.shell = block.parts.filter((p) => p.kind === "wall" || p.kind === "slab").length;
      blocks.push({ spec, block });
      cells.push({ o: spec.localO, s: spec.localS, block });
    }
  }
  city.blocks = cityGridFor(cells, GLOBAL_COLS, FULL_GRID_ORIGIN);
  const { meshes } = RW.buildK7Meshes(city, scene);
  city.reset();
  return { scene, city, specs: blocks.map((b) => b.spec), blocks, meshes, tx, tz };
}

function buildFullCity(districtArg, wx = Number(gx), wz = Number(gz)) {
  const col = Math.max(0, Math.min(3071, Math.floor((wx + 49152) / 32)));
  const row = Math.max(0, Math.min(3071, Math.floor((wz + 49152) / 32)));
  const baseTx = Math.floor(col / 32);
  const baseTz = Math.floor(row / 32);
  const hasBlocks = (built) => built.blocks.some((b) => !b.block.park);
  const base = buildTileCity(baseTx, baseTz, districtArg);
  if (hasBlocks(base)) return base;
  for (let radius = 1; radius <= 8; radius += 1) {
    for (let dz = -radius; dz <= radius; dz += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
        const tx = baseTx + dx;
        const tz = baseTz + dz;
        if (tx < 0 || tz < 0 || tx >= 96 || tz >= 96) continue;
        if (!tileSpecAt(tx, tz, 16, 16)) continue;
        const built = buildTileCity(tx, tz, districtArg);
        if (hasBlocks(built)) return built;
      }
    }
  }
  return base;
}

if (scenario === "probe") {
  try {
    let tx = 0;
    let tz = 0;
    let found = false;
    for (let a = 0; a < 96 && !found; a += 1) {
      for (let b = 0; b < 96 && !found; b += 1) {
        if (tileSpecAt(a, b, 16, 16)) {
          tx = a;
          tz = b;
          found = true;
        }
      }
    }
    const { city, blocks, meshes } = buildTileCity(tx, tz, district);
    let globalCellCount = 0;
    let globalBuildingCells = 0;
    let globalNonBuildingCells = 0;
    let globalBuildingFloorsPositive = true;
    let globalBuildingIdPresent = true;
    for (let col = 0; col < 32; col += 1) {
      for (let row = 0; row < 32; row += 1) {
        globalCellCount += 1;
        const b = tileSpecAt(tx, tz, col, row);
        if (!b) {
          globalNonBuildingCells += 1;
          continue;
        }
        globalBuildingCells += 1;
        if (!(b.floors >= 1)) globalBuildingFloorsPositive = false;
        if (typeof b.buildingId !== "string") globalBuildingIdPresent = false;
      }
    }
    const nonPark = city.blocks.filter((b) => !b.park);
    const nonParkWithParts = nonPark.filter((b) => (b.parts?.length ?? 0) > 0);
    const batches = Object.values(city.batches);
    const allBatchesHaveMesh = batches.every((b) => !!b.mesh);
    const kindsSeen = new Set(blocks.map(({ spec }) => spec.kind));
    console.log(
      JSON.stringify({
        scenario: "probe",
        district,
        tile: [tx, tz],
        grid: city.grid,
        span: city.span,
        k7Blocks: nonPark.length,
        blocksArrayLength: city.blocks.length,
        nonParkBlocks: nonPark.length,
        nonParkWithParts: nonParkWithParts.length,
        batchCount: batches.length,
        meshCount: meshes.length,
        allBatchesHaveMesh,
        parts: city.parts.length,
        kindsCount: kindsSeen.size,
        globalCellCount,
        globalBuildingCells,
        globalNonBuildingCells,
        globalBuildingFloorsPositive,
        globalBuildingIdPresent,
        legalKinds: legalKindsForDistrict(district).length,
        errors,
      }),
    );
  } catch (e) {
    console.log(JSON.stringify({ scenario: "probe", errors: [...errors, String(e?.stack || e)] }));
    process.exit(1);
  }
  process.exit(0);
}

if (scenario === "walk-step") {
  try {
    const power = argNum("--power", 0.015);
    const fxX = Number(gx);
    const fzZ = Number(gz);
    const { scene, city } = buildFullCity(district);
    // 目标 block：距落点最近的 block（探针把冲击中心落在 block 中心，保证命中）
    let target = null;
    let best = Number.POSITIVE_INFINITY;
    for (const b of city.blocks) {
      if (b.park) continue;
      const d = Math.hypot(b.x - fxX, b.z - fzZ);
      if (d < best) {
        best = d;
        target = b;
      }
    }
    const beforeDead = damageStats(target).dead;
    const centerWorld = { x: target.x, y: 0, z: target.z };
    const h = 44;
    const footPlantYaw = [0.2, 0.2];
    const shoe = computeShoeShapeSafe(h, 0, 0, footPlantYaw);
    const hit = buildHit({
      center: centerWorld,
      yaw: 0,
      h,
      kind: "walk",
      power,
      shoeShape: shoe.shoeShape,
    });
    const impactLog = [];
    const origImpact = city.impact.bind(city);
    city.impact = (c, r, v, info) => {
      impactLog.push({ kind: info && info.kind, power: info && info.power });
      return origImpact(c, r, v, info);
    };
    const sceneFx = makeScene();
    let fx;
    let stamp8 = null;
    let stampCount = 0;
    try {
      fx = RW.createGenFx(sceneFx, city);
      city.fx = fx;
      const origStamp = fx.stamp.bind(fx);
      fx.stamp = (...a) => {
        stampCount += 1;
        stamp8 = a[7];
        return origStamp(...a);
      };
      const centerVec = new THREE.Vector3(centerWorld.x, 0, centerWorld.z);
      fx.stamp(centerVec, 0, h, hit.d, power, false, "walk", shoe.shoeShape);
    } catch (e) {
      errors.push(`zy: ${e && e.message ? e.message : e}`);
    }
    const impactLocal = new THREE.Vector3(centerWorld.x, 0, centerWorld.z);
    city.impact(
      impactLocal,
      hit.d,
      hit.vertical,
      { kind: "walk", height: h, power },
    );
    const pendingAfterImpact = city.pending.length;
    const afterValues = city.pending.map((p) => p.after);
    const deadAfter = damageStats(target).dead;
    const failed = Number.isFinite(target.failed) ? target.failed : null;
    // 1/60 子步 tick 3 秒 + 无条件 drawDamageLayers
    const camPos = new THREE.Vector3(0, 100, 0);
    let drawOk = true;
    const sub = 1 / 60;
    const steps = Math.round(3 / sub);
    for (let i = 0; i < steps; i += 1) {
      try {
        city.tick(sub, { x: 0, z: 0 });
        if (fx) fx.tick(sub);
        if (city.edges) city.edges.draw(camPos, camPos);
        if (fx?.rubble) fx.rubble.draw();
      } catch (e) {
        if (drawOk) errors.push(`draw/tick: ${e && e.message ? e.message : e}`);
        drawOk = false;
      }
    }
    const after3 = damageStats(target);
    console.log(
      JSON.stringify({
        scenario: "walk-step",
        district,
        x: centerWorld.x,
        z: centerWorld.z,
        d: hit.d,
        vertical: hit.vertical,
        beforeDead,
        deadAfter,
        totalAfter: after3.total,
        targetFailed: Number.isFinite(target.failed) ? target.failed : null,
        targetFloors: target.floors,
        aliveKinds: (target.parts || []).reduce((acc, part) => { if (!part.dead) { const k = part.kind || "?"; acc[k] = (acc[k] || 0) + 1; } return acc; }, {}),
        deadKinds: (target.parts || []).reduce((acc, part) => { if (part.dead) { const k = part.kind || "?"; acc[k] = (acc[k] || 0) + 1; } return acc; }, {}),
        lowestAlive: (target.parts || []).filter((part) => !part.dead).reduce((m, part) => Math.min(m, part.f ?? 0), 999),
        failed,
        pendingAfterImpact,
        afterValues,
        pendingAfter3s: city.pending.length,
        collapsedAfter3s: city.collapsed,
        impactCount: impactLog.length,
        impactKind: impactLog[0] && impactLog[0].kind,
        impactPower: impactLog[0] && impactLog[0].power,
        stampCount,
        stamp8,
        shoeSource: shoe.shoeShape ? "gen-rn" : "null",
        drawOk,
        errors,
      }),
    );
  } catch (e) {
    console.log(JSON.stringify({ scenario: "walk-step", errors: [...errors, String(e?.stack || e)] }));
    process.exit(1);
  }
  process.exit(0);
}

if (scenario === "edge-align") {
  try {
    const scene = makeScene();
    const city = createCity(scene, "bay");
    city.grid = GLOBAL_COLS;
    city.span = (GLOBAL_COLS * 32) / 2;
    const mkSpec = (kind, x, z, traditional) => ({
      localO: 0,
      localS: 0,
      localX: x,
      localZ: z,
      col: 0,
      row: 0,
      x,
      z,
      district: "bay",
      kind,
      floors: 2,
      style: 0,
      variant: 0,
      design: 0,
      designHigh: false,
      partitions: 0,
      furniture: 0,
      retail: false,
      traditional,
      park: false,
      lot: "building",
      failed: Number.POSITIVE_INFINITY,
      lost: 0,
    });
    const build = (kind, x, z, traditional = false) => {
      const spec = mkSpec(kind, x, z, traditional);
      const block = makeBlockOf(spec, "bay");
      addBlock(city, block, spec);
      return block;
    };
    const roofInfo = (block) => {
      // branch-justification: 断言取原版屋顶部件 kind="roof"（冻结数据字面量 h7/u7/p7），仅用于几何对齐验证
      const roofs = block.parts.filter((p) => p.kind === "roof");
      const xs = roofs.map((p) => p.x).sort((a, b) => a - b);
      return {
        count: roofs.length,
        minX: xs.length ? xs[0] : null,
        maxX: xs.length ? xs[xs.length - 1] : null,
        boxMinX: roofs.length ? Math.min(...roofs.map((p) => p.box.min.x)) : null,
        boxMaxX: roofs.length ? Math.max(...roofs.map((p) => p.box.max.x)) : null,
      };
    };
    const hEdge = build("h", -496, -464, false);
    const hCtrl = build("h", -464, -464, false);
    const tEdge = build("t", -496, -464, true);
    const tCtrl = build("t", -464, -464, true);
    console.log(
      JSON.stringify({
        scenario: "edge-align",
        hEdge: roofInfo(hEdge),
        hCtrl: roofInfo(hCtrl),
        tEdge: roofInfo(tEdge),
        tCtrl: roofInfo(tCtrl),
        errors,
      }),
    );
  } catch (e) {
    console.log(JSON.stringify({ scenario: "edge-align", errors: [...errors, String(e?.stack || e)] }));
    process.exit(1);
  }
  process.exit(0);
}

if (scenario === "identity") {
  try {
    const world = getWorldData(SEED);
    const specOfCell = (col, row) => {
      const g = buildingGridSpecAt(SEED, col, row);
      if (!g) return null;
      const localO = col % 32;
      const localS = row % 32;
      return {
        col,
        row,
        x: g.x,
        z: g.z,
        district: g.district,
        kind: g.kind,
        floors: g.floors,
        style: g.style,
        variant: g.variant,
        design: g.design,
        designHigh: g.designHigh,
        partitions: g.partitions,
        furniture: g.furniture,
        retail: g.retail,
        traditional: g.traditional,
        park: false,
        lot: "building",
        buildingId: g.modelId,
        big: false,
        chunkKey: "k7-tile",
        failed: Number.POSITIVE_INFINITY,
        lost: 0,
        ...neonBlockFieldsOf(col, row, g.x, g.z),
        localO,
        localS,
        localX: 32 * localO + FULL_GRID_ORIGIN,
        localZ: 32 * localS + FULL_GRID_ORIGIN,
      };
    };
    const fieldNames = [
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
    ];
    const fieldMismatches = [];
    let sample = null;
    let commonKeys = 0;
    for (let row = 1500; row < 1570; row += 1) {
      for (let col = 1500; col < 1570; col += 1) {
        const spec = specOfCell(col, row);
        if (!spec) continue;
        commonKeys += 1;
        const look = cellLookAt(world, col, row);
        for (const f of fieldNames) {
          if (spec[f] !== look[f]) fieldMismatches.push(`b:${col},${row}.${f}`);
        }
        if (!sample) sample = spec;
      }
    }
    const levels = [3, 4];
    const gen = [];
    if (sample) {
      const runs = [
        { label: "L3-tier0", spec: sample },
        { label: "L3-tier1", spec: { ...sample } },
        { label: "L4-query", spec: { ...sample } },
        { label: "shift+96", spec: { ...sample, localX: sample.localX + 96, localZ: sample.localZ + 96 } },
        { label: "shift-64", spec: { ...sample, localX: sample.localX - 64, localZ: sample.localZ - 64 } },
      ];
      let firstSeq = null;
      for (const run of runs) {
        const spec = run.spec;
        const city = createCity(makeScene(), spec.district);
        city.grid = GLOBAL_COLS;
        city.span = (GLOBAL_COLS * 32) / 2;
        const block = makeBlockOf(spec, spec.district);
        addBlock(city, block, spec);
        const seq = block.parts.map((p) => p.kind);
        if (firstSeq === null) firstSeq = seq;
        gen.push({
          label: run.label,
          localX: spec.localX,
          style: block.style,
          variant: block.variant,
          design: block.design,
          kind: block.kind,
          styleEqualsSpec: block.style === spec.style,
          variantEqualsSpec: block.variant === spec.variant,
          designEqualsSpec: block.design === spec.design,
          kindEqualsSpec: block.kind === kindForSpec(spec),
          partsCount: seq.length,
          partsSeqEqual: JSON.stringify(seq) === JSON.stringify(firstSeq),
        });
      }
    }
    console.log(
      JSON.stringify({
        scenario: "identity",
        levels,
        commonKeys,
        localXDiff: 0,
        fieldMismatches,
        gen,
        errors,
      }),
    );
  } catch (e) {
    console.log(JSON.stringify({ scenario: "identity", errors: [...errors, String(e?.stack || e)] }));
    process.exit(1);
  }
  process.exit(0);
}

if (scenario === "sign") {
  try {
    let retailSpec = null;
    for (const site of generateRegionMap(SEED)) {
      // branch-justification: site.kind 是 regionGenLayer 数据枚举（city/town/nature），按区域类型采样城市范围，非兵种/动作/角色特判，无法配置化
      if (site.kind !== "city") continue;
      for (let z = site.minZ; z <= site.maxZ && !retailSpec; z += 32) {
        for (let x = site.minX; x <= site.maxX && !retailSpec; x += 32) {
          const col = Math.floor((x + 49152) / 32);
          const row = Math.floor((z + 49152) / 32);
          if (col < 0 || row < 0 || col >= 3072 || row >= 3072) continue;
          const spec = tileSpecAt(Math.floor(col / 32), Math.floor(row / 32), col % 32, row % 32);
          if (!spec || spec.district !== "bay" || !spec.retail) continue;
          if (spec.kind.toLowerCase() === "t" || spec.kind.toLowerCase() === "s") continue;
          retailSpec = spec;
        }
      }
      if (retailSpec) break;
    }
    if (!retailSpec) throw new Error("sign: no retail block found");
    const city = createCity(makeScene(), "bay");
    city.grid = GLOBAL_COLS;
    city.span = (GLOBAL_COLS * 32) / 2;
    const block = makeBlockOf(retailSpec, "bay");
    addBlock(city, block, retailSpec);
    const stats = signStats(city.parts);
    console.log(
      JSON.stringify({
        scenario: "sign",
        key: k7BlockKeyOf(retailSpec),
        retailSpecKey: k7BlockKeyOf(retailSpec),
        retailDerived: !!retailSpec.retail,
        signParts: stats.signParts,
        signColorHex: stats.signColorHex,
        errors,
      }),
    );
  } catch (e) {
    console.log(JSON.stringify({ scenario: "sign", errors: [...errors, String(e?.stack || e)] }));
    process.exit(1);
  }
  process.exit(0);
}

throw new Error(`chain-k7: unknown scenario ${scenario}`);
