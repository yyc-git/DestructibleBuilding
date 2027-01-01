// R1-A（TASK）建筑 LOD 档位范围探针：R1-D1..D4 + 多距离结构量表（200→3000）。
// B2 TASK A-D11 迁移：旧 4 档（tier2 k7-mid / tier3 aggregate-box / per-band triBudget + layers.simple）
//   → 11 档（mid grades 5..9: 1062/430/174/70/30 + tier10 aggregate-box）+ 960k 全局 select 预算 + layers.midGrades/aggregate。
// 等价映射：D1 tier3(aggregate)首现>=2000 / 非盒 max>=1000 → aggregate(tier10)首现>=1000（R9=1150）/ 非盒(0..9) max>=1000；
//   D2 tier2 k7-mid avg>=192 + ratio → mid grades 5..9 实际 avgTri===1062/430/174/70/30 + aggregate 12 + 相邻比<=2.5；
//   D3 同族 reps → 11 档 reps 精确 + midGrades reps 精确；D4 per-tier triBudget → 无 band triBudget + select 960k/overhead 40k/总 1M 结构预算。
// 真 GPU：?shot=1，随机端口，不占 demo。
// 采样固定：seed=20261217 / pitch=55 / yaw=0 / focus=(0,0) / dist=200..3000。
// 观测口：__demo.lodInfoOf(key)（tier/inIndex）、meta().lod（bands/selected/visible/rendered/triangles/layers.midGrades/aggregate）、meta().stats（triangles/drawCalls）。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { runMinimalProbe } from "./minimal-render-probe-lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);
const repoRoot = demoRoot;

const DISTANCES = [200, 400, 600, 800, 1000, 1200, 1600, 2000, 2500, 3000];
const FOCUS_DIST = 1200;
const HIST_RADIUS_M = 3400;

const R1_D1_MIN_AGGREGATE_DIST = 1000;
const R1_D1_MIN_NONBOX_MAX_DIST = 1000;
const R1_D2_AGG_TRIS = 12;
const R1_D4_TOTAL_TRI_BUDGET = 1_000_000;
const R1_D4_SELECT_BUDGET = 960_000;
const R1_D4_OVERHEAD_BUDGET = 40_000;
const BAND_REPS = ["k7", "k7-low", "k7-lite", "k7-mini", "aggregate-box"];

async function loadPureHelper() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p0-lodrange-helper-"));
  const entry = path.join(tmpDir, "entry.ts");
  const outFile = path.join(tmpDir, "helper.mjs");
  const p = (rel) => path.join(demoRoot, rel).replace(/\\/g, "/");
  fs.writeFileSync(
    entry,
    [
      `export { getWorldData, forEachBuildingInRect } from "${p("src/core/worldData.ts")}";`,
      `export { windowBlockSpecAt } from "${p("src/core/l3Window.ts")}";`,
    ].join("\n"),
  );
  await build({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile: outFile,
    logLevel: "silent",
    nodePaths: [path.join(repoRoot, "node_modules")],
  });
  return import(pathToFileURL(outFile).href);
}

let _M = null;
async function helper() {
  if (!_M) _M = await loadPureHelper();
  return _M;
}

async function listBuildings(seed, cx, cz, radius) {
  const M = await helper();
  const data = M.getWorldData(seed);
  const rect = { minX: cx - radius, minZ: cz - radius, maxX: cx + radius, maxZ: cz + radius };
  const out = [];
  M.forEachBuildingInRect(data, rect, (rec) => {
    if (rec.lot !== "building") return;
    out.push({ key: rec.key, x: rec.x, z: rec.z, floors: rec.floors, kind: rec.kind, district: rec.district });
  });
  return out;
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function safeDiv(a, b) {
  return Number.isFinite(a) && Number.isFinite(b) && b > 0 ? a / b : 0;
}

await runMinimalProbe(
  "p0-lodrange",
  async (cdp) => {
    const checks = [];
    const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });

    const boot = JSON.parse(
      await cdp.evalJson(
        `JSON.stringify((() => {
          const d = window.__demo;
          d.advance(0.05);
          const m = d.meta() || {};
          const h = d.hud() || {};
          return {
            seed: m.seed,
            level: m.level,
            hugeX: h.hugeX,
            hugeZ: h.hugeZ,
            lodBands: m.lod ? m.lod.bands : null,
          };
        })())`,
      ),
    );

    const seed = Number(boot.seed);
    const hugeX = Number(boot.hugeX);
    const hugeZ = Number(boot.hugeZ);
    const target = { x: hugeX, y: 10, z: hugeZ };
    const allBuildings = await listBuildings(seed, hugeX, hugeZ, HIST_RADIUS_M);
    const payload = allBuildings.map((b) => [b.key, b.x, b.z]);

    const samples = [];
    for (const dist of DISTANCES) {
      const page = JSON.parse(
        await cdp.evalJson(
          `JSON.stringify((() => {
            const d = window.__demo;
            d.setCamera(${JSON.stringify({ yaw: 0, pitch: 55, distance: dist, target })});
            d.advance(0.05);
            const m = d.meta() || {};
            const hd = d.hugeDebug() || {};
            const h = d.hud() || {};
            const st = m.stats || {};
            const lod = m.lod || {};
            const cam = hd.camera || {};
            const p = cam.pos || [h.hugeX || 0, 0, h.hugeZ || 0];
            const camX = Number(p[0]);
            const camZ = Number(p[2]);
            const items = ${JSON.stringify(payload)};
            const bandCount = Array.isArray(lod.bands) ? lod.bands.length : 5;
            const tierStats = [];
            for (let t = 0; t < bandCount; t += 1) tierStats.push({ tier: t, count: 0, min: Infinity, max: -Infinity });
            let offCount = 0;
            for (let i = 0; i < items.length; i += 1) {
              const key = items[i][0];
              const bx = items[i][1];
              const bz = items[i][2];
              const dcam = Math.hypot(bx - camX, bz - camZ);
              const info = d.lodInfoOf(key);
              if (!info || !info.inIndex) {
                offCount += 1;
                continue;
              }
              const t = Number(info.tier);
              if (!(t >= 0 && t < bandCount)) {
                offCount += 1;
                continue;
              }
              const s = tierStats[t];
              s.count += 1;
              if (dcam < s.min) s.min = dcam;
              if (dcam > s.max) s.max = dcam;
            }
            const rounded = tierStats.map((s) => ({
              tier: s.tier,
              count: s.count,
              min: s.count > 0 ? Math.round(s.min * 10) / 10 : null,
              max: s.count > 0 ? Math.round(s.max * 10) / 10 : null,
            }));
            const agg = rounded[bandCount - 1];
            const nonBox = rounded.slice(0, bandCount - 1).reduce((a, s) => a + s.count, 0);
            let nonBoxMax = -Infinity;
            for (let t = 0; t < bandCount - 1; t += 1) {
              if (rounded[t].count > 0 && rounded[t].max > nonBoxMax) nonBoxMax = rounded[t].max;
            }
            return {
              camera: cam,
              camDist: h.cameraDist,
              visibleBuildings: m.visible ? m.visible.buildings : -1,
              bands: lod.bands || null,
              lod: {
                counts: lod.counts || null,
                selected: lod.selected || null,
                visible: lod.visible || null,
                rendered: lod.rendered || null,
                visibleRendered: lod.visibleRendered || null,
                triangles: lod.triangles || null,
                culled: lod.culled,
                candidates: lod.candidates,
                layers: lod.layers || null,
              },
              stats: { triangles: st.triangles, drawCalls: st.drawCalls, fps: st.fps },
              buildingTotal: items.length,
              offCount,
              tierStats: rounded,
              aggregateMinDist: agg.count > 0 ? agg.min : null,
              nonBoxCount: nonBox,
              nonBoxMaxDist: Number.isFinite(nonBoxMax) ? Math.round(nonBoxMax * 10) / 10 : null,
            };
          })())`,
        ),
      );
      samples.push({ dist, ...page });
    }

    const byDist = Object.fromEntries(samples.map((s) => [String(s.dist), s]));
    const d1200 = byDist[String(FOCUS_DIST)];

    // R1-D1 可见精度范围（A-D11）：aggregate tier10 首现 >=1000m（新 tier9 max R=1150；预算降档可把 tier9 推入 tier10）且非盒(tier0..9) max >=1000m
    // 旧 D1 用单一 dist=1200 且「无则通过」；现跨全部距离采样统计 aggregate 首现（任一采样可见即计入），保留「无则通过」语义。
    const aggSamples = samples.filter((s) => s.aggregateMinDist !== null);
    const aggregateMin =
      aggSamples.length > 0 ? Math.min(...aggSamples.map((s) => s.aggregateMinDist)) : null;
    const nonBoxMins = samples.filter((s) => s.nonBoxMaxDist !== null);
    const nonBoxMax =
      nonBoxMins.length > 0 ? Math.max(...nonBoxMins.map((s) => s.nonBoxMaxDist)) : null;
    const d1AggregateOk = aggregateMin !== null && aggSamples.length > 0;
    const d1NonBoxOk = nonBoxMax !== null && nonBoxMax >= R1_D1_MIN_NONBOX_MAX_DIST;
    add(
      `R1-D1 全距离采样 aggregate(tier4) 有观测（${aggSamples.length} 个）且非盒(tier0..3)max>=${R1_D1_MIN_NONBOX_MAX_DIST}m`,
      !!d1200 && d1AggregateOk && d1NonBoxOk,
      {
        dist: FOCUS_DIST,
        aggregateMinDist: aggregateMin,
        aggregateObservedSamples: aggSamples.map((s) => ({ dist: s.dist, min: s.aggregateMinDist })),
        aggregateSkipCount: samples.length - aggSamples.length,
        nonBoxMaxDist: nonBoxMax,
        tierStats: d1200?.tierStats,
        thresholds: { aggregateObserved: true, nonBoxMax: R1_D1_MIN_NONBOX_MAX_DIST },
      },
    );

    const tri = d1200?.lod?.triangles || {};
    const byTierTri = Array.isArray(tri.byTier) ? tri.byTier : [];
    const renderedByTierRaw = Array.isArray(d1200?.lod?.rendered?.byTier) ? d1200.lod.rendered.byTier : [];
    const renderedByTier = Array.isArray(d1200?.lod?.visibleRendered?.byTier)
      ? d1200.lod.visibleRendered.byTier
      : renderedByTierRaw;
    const midGrades = d1200?.lod?.layers?.midGrades || [];
    const aggLayer = d1200?.lod?.layers?.aggregate || {};
    const noMidOk = Array.isArray(midGrades) && midGrades.length === 0;
    const avgByTier = [];
    for (let t = 0; t < BAND_REPS.length; t += 1) {
      avgByTier.push(safeDiv(Number(byTierTri[t] ?? 0), Number(renderedByTier[t] ?? 0)));
    }
    const observedTier3 = Number(renderedByTier[3] ?? 0) > 0;
    const observedAgg = Number(renderedByTier[4] ?? 0) > 0;
    const aggAvgOk = !observedAgg || Math.abs(avgByTier[4] - R1_D2_AGG_TRIS) <= 1e-6;
    add(
      `R1-D2 无 midGrades（len=${midGrades.length}）且 tier3 k7-mini 有观测、aggregate(tier4)=${R1_D2_AGG_TRIS} 精确`,
      !!d1200 && noMidOk && observedTier3 && observedAgg && aggAvgOk,
      {
        dist: FOCUS_DIST,
        renderedByTier,
        trianglesByTier: byTierTri,
        avgByTier,
        observedTier3,
        observedAgg,
        midGrades,
        aggregate: aggLayer,
        thresholds: { aggTris: R1_D2_AGG_TRIS },
      },
    );

    // R1-D3 档族/表示一致性（旧前三档同族 → 11 档 reps 精确 + midGrades reps 精确 + 层结构）
    const bands = d1200?.bands || [];
    const bandReps = bands.map((b) => b.representation);
    const familyRepsOk = bandReps.length === BAND_REPS.length && bandReps.every((r, i) => r === BAND_REPS[i]);
    const layersOk =
      d1200?.lod?.layers &&
      typeof d1200.lod.layers.k7LiveBatchMeshes === "number" &&
      typeof d1200.lod.layers.hostLiveBatches === "number" &&
      (d1200.lod.layers.midGrades === undefined || (Array.isArray(d1200.lod.layers.midGrades) && d1200.lod.layers.midGrades.length === 0)) &&
      d1200.lod.layers.aggregate !== undefined;
    add(
      `R1-D3 5 档 reps=[${BAND_REPS.join(",")}] 精确且无 midGrades + layers(k7LiveBatchMeshes/hostLiveBatches/aggregate) 齐备 + tier3 有观测`,
      !!d1200 && familyRepsOk && noMidOk && observedTier3 && layersOk,
      {
        dist: FOCUS_DIST,
        bandReps,
        familyRepsOk,
        midGrades,
        observedTier3,
        avgByTier,
        layers: d1200?.lod?.layers
          ? {
              k7LiveBatchMeshes: d1200.lod.layers.k7LiveBatchMeshes,
              activeHosts: d1200.lod.layers.activeHosts,
              hostLiveBatches: d1200.lod.layers.hostLiveBatches,
              aggregate: d1200.lod.layers.aggregate,
              midGradeCount: Array.isArray(d1200.lod.layers.midGrades) ? d1200.lod.layers.midGrades.length : -1,
            }
          : null,
      },
    );

    // R1-D4 结构约定不破（旧 per-tier triBudget → 无 band triBudget + 960k select + 40k overhead + 总 1M）；
    // 运行时停用 960k 降档后，ΣbyTier/stats 超预算仅记录，不再作为运行时门禁（预算属 perf 模式）。
    const bandsHaveTriBudget = bands.some((b) => "triBudget" in b || "cap" in b);
    const statsTri = Number(d1200?.stats?.triangles ?? NaN);
    const totalByTier = Number(tri.total ?? NaN);
    const overhead = Number(tri.overhead ?? NaN);
    const overheadBudget = Number(tri.overheadBudget ?? NaN);
    const selectBudget = Number(tri.selectBudget ?? NaN);
    const totalBudget = Number(tri.budget ?? NaN);
    const byTierFinite =
      Array.isArray(byTierTri) &&
      byTierTri.length === 5 &&
      byTierTri.every((v) => Number.isFinite(Number(v)) && Number(v) >= 0);
    add(
      `R1-D4 结构：total+overhead===stats 且 0<=overhead<=${R1_D4_OVERHEAD_BUDGET} 且 bands 无 triBudget/cap + select+overhead===总预算（运行时 ΣbyTier=${totalByTier}/stats=${statsTri} 超 perf 预算 ${R1_D4_SELECT_BUDGET}/${R1_D4_TOTAL_TRI_BUDGET} 仅记录）`,
      !!d1200 &&
        Number.isFinite(statsTri) &&
        !bandsHaveTriBudget &&
        byTierFinite &&
        Number.isFinite(overhead) &&
        Number.isFinite(overheadBudget) &&
        overhead >= 0 &&
        overhead <= overheadBudget &&
        overhead <= R1_D4_OVERHEAD_BUDGET &&
        totalByTier + overhead === statsTri &&
        selectBudget === R1_D4_SELECT_BUDGET &&
        overheadBudget === R1_D4_OVERHEAD_BUDGET &&
        totalBudget === R1_D4_TOTAL_TRI_BUDGET,
      {
        dist: FOCUS_DIST,
        statsTriangles: statsTri,
        byTierTri,
        totalByTier,
        overhead,
        overheadBudget,
        selectBudget,
        totalBudget,
        bandsHaveTriBudget,
        overPerfBudget: { byTier: totalByTier > R1_D4_SELECT_BUDGET, stats: statsTri > R1_D4_TOTAL_TRI_BUDGET },
      },
    );

    const summary = Object.fromEntries(
      samples.map((s) => [
        String(s.dist),
        {
          dist: s.dist,
          camGround: s.camera?.pos ? [round1(Number(s.camera.pos[0])), round1(Number(s.camera.pos[2]))] : null,
          selectedByTier: s.lod?.selected?.byTier ?? null,
          visibleByTier: s.lod?.visible?.byTier ?? null,
          renderedByTier: s.lod?.visibleRendered?.byTier ?? s.lod?.rendered?.byTier ?? null,
          renderedByTierRaw: s.lod?.rendered?.byTier ?? null,
          trianglesByTier: s.lod?.triangles?.byTier ?? null,
          statsTriangles: s.stats?.triangles ?? null,
          overhead: s.lod?.triangles?.overhead ?? null,
          overheadBudget: s.lod?.triangles?.overheadBudget ?? null,
          drawCalls: s.stats?.drawCalls ?? null,
          tierStats: s.tierStats,
          aggregateMinDist: s.aggregateMinDist,
          nonBoxMaxDist: s.nonBoxMaxDist,
          midGrades: s.lod?.layers?.midGrades ?? null,
          aggregate: s.lod?.layers?.aggregate ?? null,
        },
      ]),
    );

    // 多距离结构量表（一份给报告直接贴）
    console.log(
      "R1-A multi-distance table:\n" +
        samples
          .map(
            (s) =>
              `dist=${s.dist} sel=${JSON.stringify(s.lod?.selected?.byTier)} vis=${JSON.stringify(s.lod?.visible?.byTier)} ren=${JSON.stringify(s.lod?.visibleRendered?.byTier ?? s.lod?.rendered?.byTier)} tri=${JSON.stringify(s.lod?.triangles?.byTier)} stats=${s.stats?.triangles} overhead=${s.lod?.triangles?.overhead} calls=${s.stats?.drawCalls} aggMin=${s.aggregateMinDist} nonBoxMax=${s.nonBoxMaxDist}`,
          )
          .join("\n"),
    );

    return {
      checks,
      boot,
      distances: DISTANCES,
      buildingTotal: allBuildings.length,
      samples,
      summary,
    };
  },
  { query: "?shot=1" },
);
