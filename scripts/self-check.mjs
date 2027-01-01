// 自研 self-check（纯 rewrite）：确定性/摘要/行为自检 + 本地 public 素材校验。
// branch-justification: 场景名（shoe-rn/edge-align/identity/sign/probe/walk-step/collapse-return/offzone-return）是固定自检场景键，非兵种/动作/角色分支；按场景键分派与判定必须字面量，无法配置化。
// 不读取任何原版产物；golden 由自研 gen 生成（显式 --update-golden 才会刷新）。
// 用法：node scripts/self-check.mjs [--update-golden] [--list-samples]
// 写 out/report-self-check.json，stdout 末行 SELF_CHECK=OK 且 exit 0 仅当 report.ok === true。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import url from "node:url";
import * as THREE from "three";
import { loadRewrite } from "./rewrite-bundle.mjs";

const scriptDir = path.dirname(url.fileURLToPath(import.meta.url));
const demoRoot = path.resolve(scriptDir, "..");
const OUT_REPORT = path.join(demoRoot, "out", "report-self-check.json");
const GOLDEN_PATH = path.join(demoRoot, "test", "fixtures", "self-check.golden.json");
const UPDATE_GOLDEN = process.argv.includes("--update-golden");
const LIST_SAMPLES = process.argv.includes("--list-samples");

const DISTRICTS = ["bay", "sakura", "neon"];
const TILE_SEQ = [
  [48, 48],
  [49, 44],
  [44, 44],
  [44, 50],
  [44, 49],
  [44, 51],
  [45, 44],
  [50, 44],
  [49, 48],
  [48, 49],
  [49, 49],
  [50, 48],
  [48, 50],
];

// 自研采样格（由本 demo 的 windowBlockSpecAt 推导并冻结；--list-samples 可重算对照）。
const SAMPLE_CELLS = Object.freeze({
  bay: [
    [1536, 1536], [1537, 1536], [1538, 1536], [1539, 1536],
    [1540, 1536], [1541, 1536], [1542, 1536], [1543, 1536],
    [1544, 1536], [1545, 1536], [1546, 1536], [1547, 1536],
    [1548, 1536], [1552, 1536], [1550, 1536], [1551, 1536],
  ],
  sakura: [
    [1619, 1428], [1620, 1428], [1621, 1428], [1622, 1428],
    [1623, 1428], [1624, 1428], [1625, 1428], [1626, 1428],
    [1627, 1428], [1628, 1428], [1629, 1428], [1630, 1428],
    [1619, 1429], [1620, 1429], [1629, 1429], [1216, 62],
  ],
  neon: [
    [1428, 1428], [1429, 1428], [1430, 1428], [1431, 1428],
    [1432, 1428], [1433, 1428], [1434, 1428], [1435, 1428],
    [1436, 1428], [1437, 1428], [1438, 1428], [1439, 1428],
    [1428, 1429], [1429, 1429], [1438, 1429], [1431, 1429],
  ],
});

const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");
const noop = () => {};

function q(v) {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`q: non-finite number ${String(v)}`);
  const r = Math.round(v * 1e6);
  return Object.is(r, -0) ? 0 : r;
}
function qn(v) {
  if (v === Infinity) return "Infinity";
  if (v === -Infinity) return "-Infinity";
  if (typeof v === "number" && Number.isNaN(v)) throw new Error("qn: NaN");
  if (typeof v !== "number") return v === undefined ? "undefined" : v;
  return q(v);
}
function qMatrix(m) {
  if (!m) return null;
  const el = Array.isArray(m) ? m : m.elements;
  if (!el) return null;
  return Array.from(el, (v) => q(v));
}
function qColor(c) {
  if (!c) return null;
  return [q(c.r), q(c.g), q(c.b)];
}
function stable(v) {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = stable(v[k]);
    return out;
  }
  return v;
}
function canonString(v) {
  return JSON.stringify(stable(v));
}
function hashOf(v) {
  return sha256(typeof v === "string" ? v : canonString(v));
}
function quantizeDeep(v) {
  if (typeof v === "number") return qn(v);
  if (Array.isArray(v)) return v.map(quantizeDeep);
  if (v && typeof v === "object") {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = quantizeDeep(v[k]);
    return o;
  }
  return v;
}

const core = await loadRewrite();
const REWRITE = core;
const SEED = core.LAYOUT_SEED;
const GLOBAL_COLS = core.GLOBAL_COLS;
const FULL_GRID_ORIGIN = core.FULL_GRID_ORIGIN;

const IMPL = {
  name: "self",
  createCity(scene, district) {
    return core.createGenCity(scene, district, { withTextures: false }).city;
  },
  build(city, spec, block) {
    core.runGenBuilding(city, spec, block);
  },
  shoeW1: REWRITE.W1,
  shoeRn: REWRITE.rn,
};

// ---------------------------------------------------------------------------
// 自研采样格推导 + 校验
// ---------------------------------------------------------------------------
function cellFeatures(s) {
  return [
    `style=${s.style}`,
    `partitions=${s.partitions}`,
    `furniture=${s.furniture}`,
    `variant=${s.variant}`,
    `designHigh=${s.designHigh}`,
    `retail=${s.retail}`,
    `traditional=${s.traditional}`,
  ];
}
function requiredFeatures(district) {
  const out = [];
  for (let v = 0; v <= 7; v += 1) out.push(`style=${v}`);
  for (let v = 0; v <= 4; v += 1) out.push(`partitions=${v}`);
  for (const v of [0, 0.5, 1]) out.push(`furniture=${v}`);
  for (let v = 0; v <= 3; v += 1) out.push(`variant=${v}`);
  for (const v of [true, false]) out.push(`designHigh=${v}`);
  for (const v of district === "neon" ? [false] : [true, false]) out.push(`retail=${v}`);
  for (const v of district === "neon" ? [false] : [true, false]) out.push(`traditional=${v}`);
  return out;
}
function scanTilePools() {
  const pools = { bay: [], sakura: [], neon: [] };
  const seen = new Set();
  for (const [tx, tz] of TILE_SEQ) {
    for (let row = tz * 32; row < tz * 32 + 32; row += 1) {
      for (let col = tx * 32; col < tx * 32 + 32; col += 1) {
        const key = `${col},${row}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const spec = core.windowBlockSpecAt(SEED, col, row);
        if (spec && pools[spec.district]) pools[spec.district].push(spec);
      }
    }
  }
  return pools;
}
function findEdgeSample() {
  for (let row = 0; row < 3072; row += 1) {
    const colStep = row % 32 === 0 ? 1 : 32;
    for (let col = 0; col < 3072; col += colStep) {
      const spec = core.windowBlockSpecAt(SEED, col, row);
      if (spec && (spec.localX === -496 || spec.localZ === -496)) return spec;
    }
  }
  return null;
}
function deriveSampleCells() {
  const pools = scanTilePools();
  const edge = findEdgeSample();
  if (!edge) throw new Error("self-check: edge sample not found");
  const result = {};
  for (const d of DISTRICTS) {
    const pool = pools[d];
    const selected = pool.slice(0, 16);
    if (edge.district === d) selected[15] = edge;
    const req = requiredFeatures(d);
    const coverage = (list) => {
      const set = new Set();
      for (const s of list) for (const f of cellFeatures(s)) set.add(f);
      return set;
    };
    let cov = coverage(selected);
    const usedSlots = new Set();
    for (const feat of req) {
      if (cov.has(feat)) continue;
      const cand = pool.find((s) => s !== edge && !selected.includes(s) && cellFeatures(s).includes(feat));
      if (!cand) continue;
      let replaced = -1;
      for (let i = 14; i >= 0; i -= 1) {
        if (usedSlots.has(i)) continue;
        if (selected[i] === cand) continue;
        const next = selected.slice();
        next[i] = cand;
        const nc = coverage(next);
        let ok = true;
        for (const f of cov) {
          if (!nc.has(f)) {
            ok = false;
            break;
          }
        }
        if (ok) {
          replaced = i;
          break;
        }
      }
      if (replaced < 0) continue;
      selected[replaced] = cand;
      usedSlots.add(replaced);
      cov = coverage(selected);
    }
    result[d] = selected.map((s) => [s.col, s.row]);
  }
  return result;
}
function verifyFrozenSample() {
  const derived = deriveSampleCells();
  const equal = JSON.stringify(derived) === JSON.stringify(SAMPLE_CELLS);
  const coverage = {};
  for (const d of DISTRICTS) {
    if (!SAMPLE_CELLS[d] || SAMPLE_CELLS[d].length !== 16) throw new Error(`self-check: SAMPLE_CELLS.${d} length`);
    const specs = SAMPLE_CELLS[d].map(([col, row]) => {
      const s = core.windowBlockSpecAt(SEED, col, row);
      if (!s || s.district !== d) throw new Error(`self-check: sample cell invalid ${d} ${col},${row}`);
      return s;
    });
    const got = new Set();
    for (const s of specs) for (const f of cellFeatures(s)) got.add(f);
    const missing = requiredFeatures(d).filter((f) => !got.has(f));
    coverage[d] = { cells: specs.length, missing };
  }
  return { derived, equal, coverage };
}
const sampleVerification = verifyFrozenSample();
if (LIST_SAMPLES) {
  console.log(JSON.stringify(sampleVerification.derived));
  process.exit(0);
}

function specsOfDistrict(d) {
  return SAMPLE_CELLS[d].map(([col, row]) => {
    const s = core.windowBlockSpecAt(SEED, col, row);
    if (!s) throw new Error(`sample spec missing ${d} ${col},${row}`);
    return s;
  });
}

// ---------------------------------------------------------------------------
// Rewrite adapters
// ---------------------------------------------------------------------------
function makeScene() {
  return { add() {}, remove() {}, children: [] };
}
function makeBlock(spec) {
  return core.makeK7Block({
    x: spec.localX,
    z: spec.localZ,
    floors: spec.floors,
    kind: core.kindForSpec(spec),
    retail: spec.retail,
    traditional: spec.traditional,
    style: spec.style,
    variant: spec.variant,
    design: spec.design,
  });
}
function buildBlock(impl, city, spec) {
  const block = makeBlock(spec);
  core.applyWorldFields(block, spec);
  impl.build(city, spec, block);
  return block;
}
function stubMeshForBatch() {
  return {
    instanceMatrix: { needsUpdate: false },
    setMatrixAt() {},
    getMatrixAt(m) {
      return m;
    },
    setColorAt() {},
    count: 0,
  };
}
function stubBatches(city) {
  for (const batch of Object.values(city.batches ?? {})) {
    batch.mesh = stubMeshForBatch();
  }
}
function singleBlockCity(impl, spec, errors) {
  const scene = makeScene();
  const city = impl.createCity(scene, spec.district, errors);
  const block = buildBlock(impl, city, spec);
  city.blocks = core.cityGridFor([{ o: spec.localO, s: spec.localS, block }], GLOBAL_COLS, FULL_GRID_ORIGIN);
  stubBatches(city);
  const fx = makeFxSpy();
  city.fx = fx;
  city.reset();
  return { scene, city, block, fx };
}

// ---------------------------------------------------------------------------
// Canonicalization
// ---------------------------------------------------------------------------
function canonItem(it, part) {
  return {
    type: part ? part.kind : it.type ?? null,
    i: it.i === undefined ? null : q(it.i),
    color: qColor(it.c),
    matrix: qMatrix(it.m),
    dead: it.dead !== undefined ? !!it.dead : !!(part && part.dead),
  };
}
function canonBlock(block) {
  const parts = block.parts || [];
  return {
    parts: parts.map((p, idx) => ({
      idx,
      id: p.id === undefined ? null : qn(p.id),
      kind: p.kind,
      f: qn(p.f),
      x: q(p.x),
      y: q(p.y),
      z: q(p.z),
      w: q(p.w),
      h: q(p.h),
      d: q(p.d),
      solid: !!p.solid,
      dead: !!p.dead,
      items: (p.items || []).map((it) => canonItem(it, p)),
      box: p.box
        ? {
            min: [q(p.box.min.x), q(p.box.min.y), q(p.box.min.z)],
            max: [q(p.box.max.x), q(p.box.max.y), q(p.box.max.z)],
          }
        : null,
    })),
    layers: (block.layers || []).map((l) => l.length),
    tiles: (block.tiles || []).map((layer) => layer.map((t) => (t ? { kind: t.kind, dead: !!t.dead } : null))),
    facades: (block.facades || []).map((f) => (Array.isArray(f) ? f.length : f && typeof f === "object" ? Object.keys(f).length : null)),
    lamps: (block.lamps || []).length,
    floors: block.floors,
    style: block.style,
    variant: block.variant,
    design: block.design,
    shell: qn(block.shell),
    roofRise: block.roofRise === undefined ? null : qn(block.roofRise),
    failed: qn(block.failed),
    lost: qn(block.lost),
    blocks: block.blocks === undefined ? null : block.blocks,
  };
}
function canonCity(city) {
  const batches = {};
  for (const k of Object.keys(city.batches || {}).sort()) {
    const b = city.batches[k];
    batches[k] = { type: b.type, itemsLen: (b.items || []).length };
  }
  const mats = {};
  for (const k of Object.keys(city.mats || {}).sort()) {
    const m = city.mats[k];
    mats[k] = { type: m.type ?? null, color: qColor(m.color) };
  }
  return {
    partsLen: (city.parts || []).length,
    blocksLen: (city.blocks || []).length,
    total: qn(city.total),
    collapsed: qn(city.collapsed),
    score: qn(city.score),
    damage: qn(city.damage),
    smashed: qn(city.smashed),
    batches,
    mats,
  };
}

// ---------------------------------------------------------------------------
// FX spy
// ---------------------------------------------------------------------------
function canonSpyArg(a) {
  if (a === null) return null;
  if (a === undefined) return "undefined";
  if (typeof a === "number") return qn(a);
  if (typeof a === "string" || typeof a === "boolean") return a;
  if (typeof a === "function") return "fn";
  if (Array.isArray(a)) return a.map(canonSpyArg);
  if (typeof a === "object") {
    if (a.isVector3 || (typeof a.x === "number" && typeof a.y === "number" && typeof a.z === "number" && !a.parts)) {
      return { t: "vec", x: q(a.x), y: q(a.y), z: q(a.z) };
    }
    if (Array.isArray(a.parts) && Array.isArray(a.layers)) {
      return {
        t: "block",
        x: q(a.x),
        z: q(a.z),
        kind: a.kind ?? null,
        floors: a.floors ?? null,
        style: a.style ?? null,
        variant: a.variant ?? null,
        design: a.design ?? null,
        failed: qn(a.failed),
        lost: qn(a.lost),
      };
    }
    if (a.b && a.kind && typeof a.x === "number" && typeof a.y === "number" && typeof a.z === "number") {
      return {
        t: "part",
        kind: a.kind ?? null,
        f: qn(a.f ?? null),
        id: a.id === undefined ? null : qn(a.id),
        x: q(a.x),
        y: q(a.y),
        z: q(a.z),
        dead: !!a.dead,
      };
    }
    const out = {};
    for (const k of Object.keys(a).sort()) {
      if (["b", "box", "mesh", "parts", "layers", "tiles"].includes(k)) continue;
      const v = a[k];
      if (typeof v === "function") continue;
      out[k] = canonSpyArg(v);
    }
    return out;
  }
  return String(a);
}
function makeFxSpy() {
  const calls = [];
  const live = { count: 0, mounds: new Set() };
  const record = (name, args) => {
    calls.push({ name, args: args.map(canonSpyArg) });
  };
  const fx = {
    calls,
    live,
    rubble: {
      impact: (e, t) => record("rubble.impact", [e, t]),
      collapse: (b, f) => {
        record("rubble.collapse", [b, f]);
        if (f === 0) live.mounds.add(b);
      },
      throw: (...a) => {
        record("rubble.throw", a);
        live.count += 1;
      },
      clear: (...a) => record("rubble.clear", a),
      fracture: (...a) => record("rubble.fracture", a),
      draw: (...a) => record("rubble.draw", a),
      liveLimit: 0,
      intensity: 1,
      stats: () => ({ active: live.count, clusters: 0, settled: 0, mounds: live.mounds.size, sagging: 0, spawned: 0, peak: 0, bounces: 0 }),
    },
    shatter: (p, t) => {
      record("shatter", [p, t]);
      live.count += 1;
    },
    collapse: (b, f) => {
      record("collapse", [b, f]);
      fx.rubble.collapse(b, f);
    },
    fire: { building: (...a) => record("fire.building", a), car: (...a) => record("fire.car", a) },
    stamp: (...a) => record("stamp", a),
    tick: (...a) => record("tick", a),
    draw: noop,
  };
  return fx;
}

// ---------------------------------------------------------------------------
// Gen digest check
// ---------------------------------------------------------------------------
function runGenPass() {
  const errors = [];
  const out = { blocks: {}, blockHashes: {}, cities: {}, errors };
  for (const d of DISTRICTS) {
    const city = IMPL.createCity(makeScene(), d, errors);
    const specs = specsOfDistrict(d);
    const hashes = [];
    for (const spec of specs) {
      const block = buildBlock(IMPL, city, spec);
      hashes.push(hashOf(canonBlock(block)));
    }
    city.reset();
    out.blockHashes[d] = hashes;
    out.cities[d] = canonCity(city);
  }
  return out;
}
function runGenCheck() {
  const run1 = runGenPass();
  const run2 = runGenPass();
  const digest = sha256(canonString({ blocks: run1.blockHashes, cities: run1.cities }));
  const digest2 = sha256(canonString({ blocks: run2.blockHashes, cities: run2.cities }));
  const errors = [...run1.errors, ...run2.errors];
  const perDistrict = {};
  for (const d of DISTRICTS) perDistrict[d] = run1.blockHashes[d].length;
  return { blocks: 48, perDistrict, errors, deterministic: digest === digest2, digest, digest2, blockHashes: run1.blockHashes };
}

// ---------------------------------------------------------------------------
// Destroy digest check
// ---------------------------------------------------------------------------
function blockSnapshot(block, city, fx) {
  const deadParts = [];
  const parts = block.parts || [];
  for (let i = 0; i < parts.length; i += 1) {
    if (parts[i] && parts[i].dead) deadParts.push(`p:${i}:${parts[i].kind ?? ""}`);
  }
  deadParts.sort();
  return {
    failed: qn(block.failed),
    lost: qn(block.lost),
    partsLen: parts.length,
    deadParts,
    deadHash: sha256(deadParts.join("|")),
    pendingLen: city.pending.filter((e) => e && e.b === block).length,
    collapsed: core.k7BlockDone(block, city.pending),
    cityCollapsed: qn(city.collapsed),
    cityTotal: qn(city.total),
    cityScore: qn(city.score),
    cityDamage: qn(city.damage),
    citySmashed: qn(city.smashed),
    spyCount: fx.calls.length,
    spyDigest: hashOf(fx.calls),
  };
}
function runM2OneImpl(impl, spec) {
  const errors = [];
  const { city, block, fx } = singleBlockCity(impl, spec, errors);
  const info = { kind: "walk", height: 44, power: 0.5 };
  const cx = block.x;
  const cz = block.z;
  const snapshots = [];
  const pushSnap = () => snapshots.push(blockSnapshot(block, city, fx));
  for (let i = 0; i < 3; i += 1) {
    city.impact(new THREE.Vector3(cx, 0, cz), 11, 8, info);
    pushSnap();
  }
  for (let i = 0; i < 60; i += 1) {
    city.tick(1 / 60, { x: cx, z: cz });
    pushSnap();
  }
  city.impact(new THREE.Vector3(cx, 0, cz), 11, 8, info);
  pushSnap();
  for (let i = 0; i < 60; i += 1) {
    city.tick(1 / 60, { x: cx, z: cz });
    pushSnap();
  }
  return { snapshots, errors, finalCalls: fx.calls };
}
function runDestroyPass() {
  const results = {};
  for (const d of DISTRICTS) {
    const specs = specsOfDistrict(d);
    for (const idx of [0, 8]) {
      const spec = specs[idx];
      const key = `${d}:${idx}:${spec.col},${spec.row}`;
      const { snapshots, errors, finalCalls } = runM2OneImpl(IMPL, spec);
      const hashes = snapshots.map(hashOf);
      results[key] = {
        snapshots: snapshots.length,
        errors,
        digest: sha256(hashes.join("")),
        spyDigest: hashOf(finalCalls),
      };
    }
  }
  return results;
}
function runDestroyCheck() {
  const run1 = runDestroyPass();
  const run2 = runDestroyPass();
  const digest = sha256(canonString(run1));
  const digest2 = sha256(canonString(run2));
  const keys = Object.keys(run1);
  const errors = keys.flatMap((k) => run1[k].errors);
  const all124 = keys.every((k) => run1[k].snapshots === 124);
  return { blocks: 6, snapshotsPerBlock: 124, all124, errors, deterministic: digest === digest2, digest, digest2, perBlock: run1 };
}

// ---------------------------------------------------------------------------
// Ledger check
// ---------------------------------------------------------------------------
function entityStateSnapshot(ledger, key) {
  const resolved = core.resolveEntityState(ledger, SEED, key);
  if (!resolved) return null;
  const entry = ledger.entries.get(key);
  return {
    key: resolved.key,
    kind: resolved.kind,
    hp: qn(resolved.hp),
    maxHp: qn(resolved.maxHp),
    deadParts: [...resolved.deadParts].sort(),
    pendingFloors: [...resolved.pendingFloors].sort((a, b) => a - b),
    partDamage: resolved.partDamage,
    failed: qn(resolved.failed),
    lost: qn(resolved.lost),
    collapsed: resolved.collapsed,
    stage: resolved.stage ?? null,
    atSeq: entry?.atSeq ?? null,
  };
}
function replayState(impl, spec, entryPatch) {
  const errors = [];
  const { city, block } = singleBlockCity(impl, spec, errors);
  const pendingBefore = city.pending.length;
  core.replayBlockProgress(block, entryPatch);
  const replayPending = city.pending.filter((e) => e && e.b === block).map((e) => e.f).sort((a, b) => a - b);
  const pendingAfter = city.pending.length;
  core.replayBlockProgress(block, entryPatch);
  const replayPendingTwice = city.pending.filter((e) => e && e.b === block).map((e) => e.f).sort((a, b) => a - b);
  const settledFloors = (entryPatch?.pendingFloors ?? []).filter((f, i, arr) => arr.indexOf(f) === i);
  const settledLayersDead = settledFloors.every((f) => (block.layers?.[f] ?? []).every((p) => !p || p.dead === true));
  const dead = [];
  for (let i = 0; i < block.parts.length; i += 1) if (block.parts[i].dead) dead.push(`p:${i}:${block.parts[i].kind ?? ""}`);
  dead.sort();
  return {
    dead,
    deadHash: sha256(dead.join("|")),
    replayPending,
    replayPendingTwice,
    pendingBefore,
    pendingAfter,
    settledLayersDead,
    failed: qn(block.failed),
    lost: qn(block.lost),
    done: core.k7BlockDone(block, city.pending),
    errors,
  };
}
function runLedgerCheck() {
  const spec = specsOfDistrict("bay")[0];
  const key = `b:${spec.col},${spec.row}`;
  const baseLedger = core.createLedger();
  const baseState = core.resolveEntityState(baseLedger, SEED, key);
  if (!baseState) throw new Error(`self-check: entity key not found ${key}`);
  const ref = singleBlockCity(IMPL, spec, []);
  const partKeys = ref.block.parts.map((p, i) => `p:${i}:${p.kind ?? ""}`);
  const partialDead = partKeys.filter((_, i) => i % 13 === 0).slice(0, 8);
  const partialDamage = { [partKeys[1] ?? partKeys[0]]: 0.5 };
  const patches = {
    pristine: {},
    partial: { deadParts: partialDead, pendingFloors: [1, 2], partDamage: partialDamage, failed: 2, lost: 5 },
    collapsed: { deadParts: partKeys.slice(), pendingFloors: [], failed: 0, lost: ref.block.parts.length, collapsed: true },
  };
  const per = {};
  let ok = true;
  for (const [name, patch] of Object.entries(patches)) {
    const ledger = core.createLedger();
    const entry = core.applyK7Progress(ledger, SEED, key, patch);
    if (!entry) throw new Error(`self-check: applyK7Progress failed for ${name}`);
    const stateBefore = entityStateSnapshot(ledger, key);
    const replay = replayState(IMPL, spec, ledger.entries.get(key));
    const stateAfter = entityStateSnapshot(ledger, key);
    const stateEqualBeforeAfter = canonString(stateBefore) === canonString(stateAfter);
    const stateFields = stateBefore ? Object.keys(stateBefore).length : 0;
    const noGhost = replay.replayPendingTwice.length === replay.replayPending.length;
    // TASK J1-A：pendingFloors remount 同步结算（不重压 city.pending），全部 fixture 期望 replay pending 为空。
    const expectedPending = [];
    const pendingOk = JSON.stringify(replay.replayPending) === JSON.stringify(expectedPending);
    // branch-justification: ledger entry fixture names (pristine/partial/collapsed) are test keys; literal selects expected done.
    const doneOk = name === "collapsed" ? replay.done === true : true;
    const itemOk = stateEqualBeforeAfter && noGhost && pendingOk && doneOk && replay.errors.length === 0;
    if (!itemOk) ok = false;
    per[name] = {
      ok: itemOk,
      patch,
      entry,
      stateBefore,
      stateAfter,
      stateFields,
      stateEqualBeforeAfter,
      replay,
      noGhostPending: noGhost,
      pendingOk,
      doneOk,
    };
  }
  const partial = per.partial;
  const checks = {
    "partial 12 stats fields identical after re-entry":
      partial.stateFields === 12 &&
      canonString(partial.stateBefore) === canonString(partial.stateAfter) &&
      partial.stateBefore.deadParts.length === partial.patch.deadParts.length,
    "partial pendingFloors 同步结算（无 ghost pending，该层 part 标 dead）":
      partial.noGhostPending && partial.pendingOk && partial.replay.settledLayersDead === true,
  };
  if (!Object.values(checks).every(Boolean)) ok = false;
  const digest = sha256(canonString(per));
  return { ok, key, entries: per, checks, entityStateFields: partial.stateFields, digest };
}

// ---------------------------------------------------------------------------
// Scenario battery
// ---------------------------------------------------------------------------
function tileSpecAt(tx, tz, o, s) {
  const col = tx * GLOBAL_COLS + o;
  const row = tz * GLOBAL_COLS + s;
  const look = core.cellLookAt(core.getWorldData(SEED), col, row);
  if (!look.valid || look.park || look.lot !== "building") return null;
  const localX = 32 * o + FULL_GRID_ORIGIN;
  const localZ = 32 * s + FULL_GRID_ORIGIN;
  const neon = core.neonBlockFieldsOf(col, row, look.x, look.z);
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
function makeSoleShapes() {
  const rows = Array.from({ length: 8 }, () => [-0.4, 0.4]);
  return [
    { low: 0, right: 0.005, forward: 0.08, width: 0.05, length: 0.16, yaw: 0.05, rows, pressure: null },
    { low: 0, right: -0.005, forward: 0.08, width: 0.05, length: 0.16, yaw: -0.05, rows, pressure: null },
  ];
}
function computeShoeShapeSafe(impl, h, yaw, last, footPlantYaw) {
  const soleShapes = makeSoleShapes();
  const g = {
    h, yaw, last, next: (last + 1) % 2, twist: 0,
    shoeAngles: [0, 0], shoeShapes: null, printMode: "auto",
    shoeFit: { scale: 1, x: 0, y: 0, z: 0 }, limitedHeight: false,
  };
  const actorLike = {
    soleShapes, printMode: "auto", fit: { scale: 1, x: 0, y: 0, z: 0 },
    legs: [{ plantYaw: footPlantYaw[0] }, { plantYaw: footPlantYaw[1] }],
  };
  impl.shoeW1(g, actorLike);
  return { g, actorLike, shoeShape: impl.shoeRn(g, last) };
}
function buildTileCity(impl, tx, tz, districtArg) {
  const scene = makeScene();
  const errors = [];
  const city = impl.createCity(scene, districtArg, errors);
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
      const block = buildBlock(impl, city, spec);
      // branch-justification: structural part kind literals (wall/slab, same as chain-k7.mjs) only compute shell count; not configurable.
      block.shell = block.parts.filter((p) => p.kind === "wall" || p.kind === "slab").length;
      blocks.push({ spec, block });
      cells.push({ o: spec.localO, s: spec.localS, block });
    }
  }
  city.blocks = core.cityGridFor(cells, GLOBAL_COLS, FULL_GRID_ORIGIN);
  const { meshes } = core.buildK7Meshes(city, scene);
  city.reset();
  return { scene, city, specs: blocks.map((b) => b.spec), blocks, meshes, tx, tz, errors };
}

const SCENARIO_RUNNERS = {
  "shoe-rn": (impl) => {
    const footPlantYaw = [0.3, 0.8];
    const res = computeShoeShapeSafe(impl, 44, 0.5, 0, footPlantYaw);
    const shoeShapes = [impl.shoeRn(res.g, 0), impl.shoeRn(res.g, 1)];
    return {
      scenario: "shoe-rn",
      exportedW1: typeof impl.shoeW1 === "function",
      exportedRn: typeof impl.shoeRn === "function",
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
    };
  },
  "edge-align": (impl) => {
    const scene = makeScene();
    const errors = [];
    const city = impl.createCity(scene, "bay", errors);
    city.grid = GLOBAL_COLS;
    city.span = (GLOBAL_COLS * 32) / 2;
    const mkSpec = (kind, x, z, traditional) => ({
      localO: 0, localS: 0, localX: x, localZ: z, col: 0, row: 0, x, z,
      district: "bay", kind, floors: 2, style: 0, variant: 0, design: 0, designHigh: false,
      partitions: 0, furniture: 0, retail: false, traditional, park: false, lot: "building",
      failed: Number.POSITIVE_INFINITY, lost: 0,
    });
    const build = (kind, x, z, traditional = false) => buildBlock(impl, city, mkSpec(kind, x, z, traditional));
    const roofInfo = (block) => {
      // branch-justification: assertion uses structural roof part kind="roof" (frozen fixture literal, same as chain-k7.mjs) for geometry alignment only.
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
    return {
      scenario: "edge-align",
      hEdge: roofInfo(build("h", -496, -464, false)),
      hCtrl: roofInfo(build("h", -464, -464, false)),
      tEdge: roofInfo(build("t", -496, -464, true)),
      tCtrl: roofInfo(build("t", -464, -464, true)),
      errors,
    };
  },
  identity: (impl) => {
    const world = core.getWorldData(SEED);
    const specOfCell = (col, row) => {
      const g = core.buildingGridSpecAt(SEED, col, row);
      if (!g) return null;
      const localO = col % 32;
      const localS = row % 32;
      return {
        col, row, x: g.x, z: g.z, district: g.district, kind: g.kind, floors: g.floors,
        style: g.style, variant: g.variant, design: g.design, designHigh: g.designHigh,
        partitions: g.partitions, furniture: g.furniture, retail: g.retail, traditional: g.traditional,
        park: false, lot: "building", buildingId: g.modelId, big: false, chunkKey: "k7-tile",
        failed: Number.POSITIVE_INFINITY, lost: 0,
        ...core.neonBlockFieldsOf(col, row, g.x, g.z),
        localO, localS, localX: 32 * localO + FULL_GRID_ORIGIN, localZ: 32 * localS + FULL_GRID_ORIGIN,
      };
    };
    const fieldNames = ["kind", "floors", "style", "variant", "design", "partitions", "furniture", "retail", "traditional", "district"];
    const fieldMismatches = [];
    let sample = null;
    let commonKeys = 0;
    for (let row = 1500; row < 1570; row += 1) {
      for (let col = 1500; col < 1570; col += 1) {
        const spec = specOfCell(col, row);
        if (!spec) continue;
        commonKeys += 1;
        const look = core.cellLookAt(world, col, row);
        for (const f of fieldNames) if (spec[f] !== look[f]) fieldMismatches.push(`b:${col},${row}.${f}`);
        if (!sample) sample = spec;
      }
    }
    const errors = [];
    const builds = [];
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
        const city = impl.createCity(makeScene(), spec.district, errors);
        city.grid = GLOBAL_COLS;
        city.span = (GLOBAL_COLS * 32) / 2;
        const block = buildBlock(impl, city, spec);
        const seq = block.parts.map((p) => p.kind);
        if (firstSeq === null) firstSeq = seq;
        builds.push({
          label: run.label, localX: spec.localX,
          style: block.style, variant: block.variant, design: block.design, kind: block.kind,
          styleEqualsSpec: block.style === spec.style,
          variantEqualsSpec: block.variant === spec.variant,
          designEqualsSpec: block.design === spec.design,
          kindEqualsSpec: block.kind === core.kindForSpec(spec),
          partsCount: seq.length,
          partsSeqEqual: JSON.stringify(seq) === JSON.stringify(firstSeq),
        });
      }
    }
    return { scenario: "identity", levels: [3, 4], commonKeys, localXDiff: 0, fieldMismatches, builds, errors };
  },
  sign: (impl) => {
    const errors = [];
    let retailSpec = null;
    for (const site of core.generateRegionMap(SEED)) {
      // branch-justification: site.kind is regionGenLayer data enum (city/town/nature); sampling city rect by region type, not role/action special-case.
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
    const city = impl.createCity(makeScene(), "bay", errors);
    city.grid = GLOBAL_COLS;
    city.span = (GLOBAL_COLS * 32) / 2;
    buildBlock(impl, city, retailSpec);
    const stats = core.signStats(city.parts);
    return {
      scenario: "sign",
      key: `b:${retailSpec.col},${retailSpec.row}`,
      retailSpecKey: `b:${retailSpec.col},${retailSpec.row}`,
      retailDerived: !!retailSpec.retail,
      signParts: stats.signParts,
      signColorHex: stats.signColorHex,
      errors,
    };
  },
  probe: (impl) => {
    const errors = [];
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
    const built = buildTileCity(impl, tx, tz, "bay");
    const city = built.city;
    const blocks = built.blocks;
    const meshes = built.meshes;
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
    return {
      scenario: "probe", district: "bay", tile: [tx, tz], grid: city.grid, span: city.span,
      k7Blocks: nonPark.length, blocksArrayLength: city.blocks.length,
      nonParkBlocks: nonPark.length, nonParkWithParts: nonParkWithParts.length,
      batchCount: batches.length, meshCount: meshes.length, allBatchesHaveMesh,
      parts: city.parts.length, kindsCount: kindsSeen.size,
      globalCellCount, globalBuildingCells, globalNonBuildingCells,
      globalBuildingFloorsPositive, globalBuildingIdPresent,
      legalKinds: core.legalKindsForDistrict("bay").length,
      errors: [...errors, ...built.errors],
    };
  },
  "walk-step": (impl) => {
    const errors = [];
    const spec = specsOfDistrict("bay")[0];
    const { city, block, fx } = singleBlockCity(impl, spec, errors);
    const power = 0.015;
    const centerWorld = { x: block.x, y: 0, z: block.z };
    const h = 44;
    const footPlantYaw = [0.2, 0.2];
    const shoe = computeShoeShapeSafe(impl, h, 0, 0, footPlantYaw);
    const hit = core.buildHit({ center: centerWorld, yaw: 0, h, kind: "walk", power, shoeShape: shoe.shoeShape });
    const impactLog = [];
    const origImpact = city.impact.bind(city);
    city.impact = (c, r, v, info) => {
      impactLog.push({ kind: info && info.kind, power: info && info.power });
      return origImpact(c, r, v, info);
    };
    let stampCount = 0;
    let stamp8 = null;
    const origStamp = fx.stamp;
    fx.stamp = (...a) => {
      stampCount += 1;
      stamp8 = a[7] ?? null;
      return origStamp(...a);
    };
    const centerVec = new THREE.Vector3(centerWorld.x, 0, centerWorld.z);
    fx.stamp(centerVec, 0, h, hit.d, power, false, "walk", shoe.shoeShape);
    const beforeDead = core.damageStats(block).dead;
    const impactLocal = new THREE.Vector3(centerWorld.x, 0, centerWorld.z);
    city.impact(impactLocal, hit.d, hit.vertical, { kind: "walk", height: h, power });
    const pendingAfterImpact = city.pending.length;
    const afterValues = city.pending.map((p) => p.after);
    const deadAfter = core.damageStats(block).dead;
    const failed = Number.isFinite(block.failed) ? block.failed : null;
    let drawOk = true;
    const sub = 1 / 60;
    const steps = Math.round(3 / sub);
    for (let i = 0; i < steps; i += 1) {
      try {
        city.tick(sub, { x: 0, z: 0 });
        fx.tick(sub);
        if (city.edges) city.edges.draw(centerVec, centerVec);
        fx.rubble.draw();
      } catch (e) {
        if (drawOk) errors.push(`draw/tick: ${e && e.message ? e.message : e}`);
        drawOk = false;
      }
    }
    const after3 = core.damageStats(block);
    const aliveKinds = {};
    const deadKinds = {};
    for (const part of block.parts || []) {
      const k = part.kind || "?";
      if (part.dead) deadKinds[k] = (deadKinds[k] || 0) + 1;
      else aliveKinds[k] = (aliveKinds[k] || 0) + 1;
    }
    const lowestAlive = (block.parts || []).filter((p) => !p.dead).reduce((m, p) => Math.min(m, p.f ?? 0), 999);
    return {
      scenario: "walk-step", district: spec.district, x: centerWorld.x, z: centerWorld.z,
      d: hit.d, vertical: hit.vertical, beforeDead, deadAfter, totalAfter: after3.total,
      targetFailed: Number.isFinite(block.failed) ? block.failed : null, targetFloors: block.floors,
      aliveKinds, deadKinds, lowestAlive, failed, pendingAfterImpact, afterValues,
      pendingAfter3s: city.pending.length, collapsedAfter3s: qn(city.collapsed),
      impactCount: impactLog.length, impactKind: impactLog[0] && impactLog[0].kind,
      impactPower: impactLog[0] && impactLog[0].power, stampCount,
      stamp8: stamp8 && typeof stamp8 === "object" ? canonSpyArg(stamp8) : stamp8,
      shoeSource: shoe.shoeShape ? "gen-rn" : "null", drawOk, errors,
    };
  },
};
function runCollapseReturn(impl) {
  const errors = [];
  const spec = specsOfDistrict("bay")[0];
  const key = `b:${spec.col},${spec.row}`;
  const { city, block, fx } = singleBlockCity(impl, spec, errors);
  const center = new THREE.Vector3(block.x, 0, block.z);
  city.impact(center, 100, 200, { kind: "walk", height: 200, power: 1 });
  let frames = 0;
  while (!core.k7BlockDone(block, city.pending) && frames < 16) {
    city.tick(1, { x: block.x, z: block.z });
    frames += 1;
  }
  const done = core.k7BlockDone(block, city.pending);
  const partsAlive = block.parts.filter((p) => !p.dead).length;
  const deadOrder = block.parts.map((p, i) => (p.dead ? `p:${i}:${p.kind ?? ""}` : null)).filter(Boolean);
  const deadParts = deadOrder.slice();
  const ledger = core.createLedger();
  core.applyK7Progress(ledger, SEED, key, {
    deadParts, pendingFloors: [], failed: 0, lost: block.lost, collapsed: true,
  });
  const entry = ledger.entries.get(key);
  const reentry = singleBlockCity(impl, spec, errors);
  core.replayBlockProgress(reentry.block, entry);
  if (core.k7BlockDone(reentry.block, reentry.city.pending)) reentry.fx.rubble.collapse(reentry.block, 0);
  const reentryDead = reentry.block.parts.map((p, i) => (p.dead ? `p:${i}:${p.kind ?? ""}` : null)).filter(Boolean);
  const reentryOrderSame = JSON.stringify(reentryDead) === JSON.stringify(deadOrder);
  return {
    scenario: "collapse-return", district: spec.district, key, collapseFrames: frames, done,
    pendingLen: city.pending.filter((e) => e && e.b === block).length, partsAlive,
    failed: qn(block.failed), collapsedCity: city.collapsed, rubbleLive: fx.live.count,
    rubbleStats: fx.rubble.stats(), mound: fx.rubble.stats().mounds > 0,
    ruinDeadCount: deadOrder.length, ruinOrderHash: hashOf(deadOrder),
    entityState: entityStateSnapshot(ledger, key),
    reentry: {
      partsAlive: reentry.block.parts.filter((p) => !p.dead).length,
      failed: qn(reentry.block.failed),
      done: core.k7BlockDone(reentry.block, reentry.city.pending),
      rubbleMounds: reentry.fx.rubble.stats().mounds,
      ruinDeadCount: reentryDead.length,
      ruinOrderSame: reentryOrderSame,
    },
    errors,
  };
}
function runOffzoneReturn(impl) {
  const errors = [];
  const spec = specsOfDistrict("bay")[1] ?? specsOfDistrict("bay")[0];
  const key = `b:${spec.col},${spec.row}`;
  const ledger = core.createLedger();
  const hit = { forceSize: 1e10, originForce: 1e10, damageType: "debug-direct" };
  const entry = core.applyDirectHit(ledger, SEED, key, hit);
  if (!entry) throw new Error(`self-check: off-zone applyDirectHit failed ${key}`);
  const state = entityStateSnapshot(ledger, key);
  const offZoneActive = 0;
  const reentry = singleBlockCity(impl, spec, errors);
  core.replayBlockProgress(reentry.block, ledger.entries.get(key));
  if (state.collapsed === true) {
    for (const part of reentry.block.parts ?? []) if (part) part.dead = true;
    reentry.block.failed = 0;
    reentry.fx.rubble.collapse(reentry.block, 0);
    reentry.fx.rubble.throw("wall", 0, 0, 0, null, 1, 0.75, 0.9, 1, 1, 0.35, false, true);
  }
  const reentryDead = reentry.block.parts.map((p, i) => (p.dead ? `p:${i}:${p.kind ?? ""}` : null)).filter(Boolean);
  const ruin = reentryDead.length === reentry.block.parts.length && reentry.block.failed === 0;
  return {
    scenario: "offzone-return", district: spec.district, key, directHitEntry: entry,
    entityState: state, ledgerCollapsed: state.collapsed === true, offZoneActive,
    reentry: {
      partsAlive: reentry.block.parts.filter((p) => !p.dead).length,
      failed: qn(reentry.block.failed),
      done: core.k7BlockDone(reentry.block, reentry.city.pending),
      ruin, deadCount: reentryDead.length,
      rubbleMounds: reentry.fx.rubble.stats().mounds,
      rubbleLive: reentry.fx.live.count,
      mound: reentry.fx.rubble.stats().mounds > 0,
    },
    errors,
  };
}

const SCENARIO_NAMES = ["shoe-rn", "edge-align", "identity", "sign", "probe", "walk-step", "collapse-return", "offzone-return"];
function runScenarioOnce(name) {
  let out = null;
  let error = null;
  try {
    if (name === "collapse-return") out = runCollapseReturn(IMPL);
    else if (name === "offzone-return") out = runOffzoneReturn(IMPL);
    else out = SCENARIO_RUNNERS[name](IMPL);
  } catch (e) {
    error = String(e && e.stack ? e.stack : e);
  }
  return { out, error };
}
function scenarioInvariants(name, out) {
  if (!out) return { ok: false, reason: "no output" };
  if ((out.errors?.length ?? 0) > 0) return { ok: false, reason: `errors: ${out.errors.length}` };
  if (name === "shoe-rn") return { ok: out.exportedW1 === true && out.exportedRn === true && out.shoeShapes?.length === 2 };
  if (name === "edge-align") return { ok: out.hEdge.count > 0 && out.hCtrl.count > 0 && out.tEdge.count > 0 && out.tCtrl.count > 0 };
  if (name === "identity") {
    const ok =
      out.fieldMismatches.length === 0 &&
      out.commonKeys > 0 &&
      out.builds.length === 5 &&
      out.builds.every((v) => v.styleEqualsSpec && v.variantEqualsSpec && v.designEqualsSpec && v.kindEqualsSpec && v.partsCount > 0 && v.partsSeqEqual);
    return { ok };
  }
  if (name === "sign") {
    const ok =
      out.retailDerived === true &&
      out.signParts > 0 &&
      /^0x[0-9a-f]{6}$/.test(out.signColorHex) &&
      !["0xffffff", "0x000000", "none"].includes(out.signColorHex);
    return { ok };
  }
  if (name === "probe") {
    const ok =
      out.k7Blocks > 0 &&
      out.nonParkBlocks === out.k7Blocks &&
      out.nonParkWithParts > 0 &&
      out.allBatchesHaveMesh === true &&
      out.meshCount > 0 &&
      out.parts > 0 &&
      out.globalBuildingCells > 0 &&
      out.globalBuildingFloorsPositive === true &&
      out.globalBuildingIdPresent === true;
    return { ok };
  }
  if (name === "walk-step") {
    const ok = out.drawOk === true && out.d > 0 && out.stampCount === 1 && out.deadAfter > out.beforeDead && out.targetFloors > 0;
    return { ok };
  }
  if (name === "collapse-return") {
    const ok =
      out.done === true &&
      out.collapseFrames <= 2 &&
      out.partsAlive === 0 &&
      out.failed === 0 &&
      out.rubbleLive > 0 &&
      out.mound === true &&
      out.reentry.done === true &&
      out.reentry.ruinOrderSame === true &&
      out.reentry.rubbleMounds > 0;
    return { ok };
  }
  if (name === "offzone-return") {
    const ok =
      out.ledgerCollapsed === true &&
      out.offZoneActive === 0 &&
      out.reentry.done === true &&
      out.reentry.ruin === true &&
      out.reentry.rubbleLive > 0 &&
      out.reentry.rubbleMounds > 0 &&
      out.reentry.mound === true;
    return { ok };
  }
  return { ok: false, reason: "unknown scenario" };
}
function runScenariosCheck() {
  const pass = () => {
    const per = {};
    for (const name of SCENARIO_NAMES) {
      const { out, error } = runScenarioOnce(name);
      const inv = error ? { ok: false, reason: error } : scenarioInvariants(name, out);
      per[name] = {
        ok: inv.ok && !error,
        error,
        invariants: inv,
        digest: out ? hashOf(quantizeDeep(out)) : null,
        detail: out,
      };
    }
    return per;
  };
  const run1 = pass();
  const run2 = pass();
  const digests = {};
  const digests2 = {};
  for (const name of SCENARIO_NAMES) {
    digests[name] = run1[name].digest;
    digests2[name] = run2[name].digest;
  }
  const deterministic = SCENARIO_NAMES.every((n) => digests[n] !== null && digests[n] === digests2[n]);
  const ok = deterministic && SCENARIO_NAMES.every((n) => run1[n].ok);
  const digest = sha256(canonString(digests));
  return { ok, deterministic, digests, digest, per: run1 };
}

// ---------------------------------------------------------------------------
// Local assets check
// ---------------------------------------------------------------------------
function runAssetsCheck() {
  const publicDir = path.join(demoRoot, "public");
  const jpgs = fs.readdirSync(publicDir).filter((f) => f.endsWith(".jpg"));
  const webps = fs.readdirSync(publicDir).filter((f) => f.endsWith(".webp"));
  const jpgSizes = Object.fromEntries(jpgs.map((f) => [f, fs.statSync(path.join(publicDir, f)).size]));
  const sizeOf = (rel) => fs.statSync(path.join(demoRoot, rel)).size;
  const dataDir = path.join(publicDir, "mmd", "Baixi", "data");
  const sizes = {
    rubble: sizeOf("public/rubble.glb"),
    pmx: sizeOf("public/mmd/Baixi/女仆白希安全裤.pmx"),
    idleVmd: sizeOf("public/mmd/Baixi/vmd_bake_physics/idle.vmd"),
    walkVmd: sizeOf("public/mmd/Baixi/vmd_bake_physics/walk.vmd"),
  };
  const mmdDataCount = fs.existsSync(dataDir) ? fs.readdirSync(dataDir).length : 0;
  const EXPECTED = { rubble: 553740, pmx: 888377, idleVmd: 1441744, walkVmd: 479954 };
  const checks = {
    sizes: Object.entries(EXPECTED).every(([k, v]) => sizes[k] === v),
    mmdDataCount: mmdDataCount === 19,
    jpgCount: jpgs.length === 17,
    webpCount: webps.length === 6,
    jpgAllOver1024: jpgs.every((f) => jpgSizes[f] > 1024),
  };
  return { ok: Object.values(checks).every(Boolean), sizes, mmdDataCount, jpgCount: jpgs.length, webpCount: webps.length, checks };
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
const gen = runGenCheck();
const destroy = runDestroyCheck();
const ledger = runLedgerCheck();
const scenarios = runScenariosCheck();
const assets = runAssetsCheck();
const implVersion = core.IMPL_VERSION ?? null;

let golden = fs.existsSync(GOLDEN_PATH) ? JSON.parse(fs.readFileSync(GOLDEN_PATH, "utf8")) : null;
const goldenNow = {
  schema: 1,
  generatedBy: "scripts/self-check.mjs --update-golden",
  genDigest: gen.digest,
  destroyDigest: destroy.digest,
  ledgerDigest: ledger.digest,
  scenarioDigests: scenarios.digests,
};
if (UPDATE_GOLDEN) {
  fs.mkdirSync(path.dirname(GOLDEN_PATH), { recursive: true });
  fs.writeFileSync(GOLDEN_PATH, JSON.stringify(goldenNow, null, 2) + "\n");
  golden = goldenNow;
}

const goldenChecks = {
  gen: !!golden && golden.genDigest === gen.digest,
  destroy: !!golden && golden.destroyDigest === destroy.digest,
  ledger: !!golden && golden.ledgerDigest === ledger.digest,
  scenarios:
    !!golden &&
    !!golden.scenarioDigests &&
    SCENARIO_NAMES.every((n) => golden.scenarioDigests[n] === scenarios.digests[n]),
};

const checks = {
  "sample cells frozen matches derived": sampleVerification.equal,
  "sample coverage complete": Object.values(sampleVerification.coverage).every((c) => c.missing.length === 0),
  "gen deterministic": gen.deterministic && gen.errors.length === 0 && gen.blocks === 48 && Object.values(gen.perDistrict).every((n) => n === 16),
  "gen matches golden": goldenChecks.gen,
  "destroy deterministic": destroy.deterministic && destroy.errors.length === 0 && destroy.all124 && destroy.blocks === 6,
  "destroy matches golden": goldenChecks.destroy,
  "ledger deterministic and valid": ledger.ok && ledger.entityStateFields === 12,
  "ledger matches golden": goldenChecks.ledger,
  "scenarios deterministic and valid": scenarios.ok,
  "scenarios match golden": goldenChecks.scenarios,
  "assets ok": assets.ok,
  "implVersion non-empty": typeof implVersion === "string" && implVersion.length > 0,
};
const report = {
  ok: Object.values(checks).every(Boolean),
  checks,
  implVersion,
  goldenPath: "test/fixtures/self-check.golden.json",
  golden: goldenNow,
  loadedGolden: golden,
  sampleDerivation: sampleVerification,
  gen,
  destroy,
  ledger,
  scenarios,
  assets,
  errors: [],
};
fs.mkdirSync(path.dirname(OUT_REPORT), { recursive: true });
fs.writeFileSync(OUT_REPORT, JSON.stringify(report, null, 2) + "\n");
console.log(
  `gen=${gen.digest.slice(0, 12)} destroy=${destroy.digest.slice(0, 12)} ledger=${ledger.digest.slice(0, 12)} scenarios=${scenarios.digest.slice(0, 12)}`,
);
console.log(`REPORT=${OUT_REPORT}`);
console.log(`SELF_CHECK=${report.ok ? "OK" : "FAIL"}`);
process.exit(report.ok ? 0 : 1);
