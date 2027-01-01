// Dev-only esbuild loader for the self-hosted rewrite (v3-demo src/gen + core + k7Build).
// Bundles the extensionless-import TS sources into a temp ESM module so Node scripts
// (chain-k7.mjs, self-check.mjs) can consume the same code as the browser build.
// Read-only: writes only temp/out files and removes them after import.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import url from "node:url";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const scriptDir = path.dirname(url.fileURLToPath(import.meta.url));
export const demoRoot = path.resolve(scriptDir, "..");
export const repoRoot = demoRoot;

const p = (rel) => path.join(demoRoot, rel).replace(/\\/g, "/");

let cached = null;

export async function loadRewrite() {
  if (cached) return cached;
  const stamp = `${process.pid}-${Date.now()}`;
  const entryFile = path.join(os.tmpdir(), `v3-rewrite-entry-${stamp}.ts`);
  const outFile = path.join(demoRoot, "out", `.rewrite-bundle-${stamp}.mjs`);
  const contents = [
    `export * from "${p("src/gen/index.ts")}";`,
    `export { W1, rn, Dp, C2, Xn, kb } from "${p("src/gen/foot.ts")}";`,
    `export { createGenCity, createGenFx, runGenBuilding, applyWorldFields, kindForSpec, callDistrictOfSpec, IMPL_VERSION } from "${p("src/core/genBlock.ts")}";`,
    `export { buildK7Meshes, packBatchMesh, resolveBatchGeometry, collectDeadItems, k7LodKeepLevelOf } from "${p("src/render/k7Build.ts")}";`,
    `export { LAYOUT_SEED, GLOBAL_COLS, FULL_GRID_ORIGIN, legalKindsForDistrict, kindFloorsMax, neonBlockFieldsOf, isRetailKind, isTraditionalKind } from "${p("src/core/layout.ts")}";`,
    `export { windowBlockSpecAt } from "${p("src/core/l3Window.ts")}";`,
    `export { makeK7Block, cityGridFor, damageStats, replayBlockProgress, k7BlockProgressSnapshot, k7BlockDone, hasReplayableProgress, stubBlock } from "${p("src/core/k7Destroy.ts")}";`,
    `export { createLedger, applyK7Progress, resolveEntityState, applyDirectHit, applyDamageEvent, applyDamageEventEager } from "${p("src/core/destroyLedger.ts")}";`,
    `export { cellLookAt, getWorldData } from "${p("src/core/worldData.ts")}";`,
    `export { buildingGridSpecAt } from "${p("src/core/gridCity.ts")}";`,
    `export { generateRegionMap } from "${p("src/core/regionGenLayer.ts")}";`,
    `export { buildHit } from "${p("src/core/footstep.ts")}";`,
    `export { signStats } from "${p("src/core/sign.ts")}";`,
  ].join("\n");
  fs.writeFileSync(entryFile, contents);
  try {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    await build({
      entryPoints: [entryFile],
      bundle: true,
      format: "esm",
      platform: "node",
      outfile: outFile,
      logLevel: "silent",
      external: ["three"],
      nodePaths: [path.join(repoRoot, "node_modules")],
    });
    cached = await import(pathToFileURL(outFile).href);
    return cached;
  } finally {
    try {
      fs.unlinkSync(entryFile);
    } catch {}
    try {
      fs.unlinkSync(outFile);
    } catch {}
  }
}
