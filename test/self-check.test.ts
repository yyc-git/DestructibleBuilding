// bug-files: demos/v3-1-1-demo/src/render/k7Layer.ts, demos/v3-1-1-demo/src/render/k7TileHost.ts, demos/v3-1-1-demo/src/core/destroyLedger.ts
// test-change: TASK B2 — oracle 对拍外迁后改为自研 self-check（确定性/摘要/golden/场景不变量）
// real-chain: scripts/self-check.mjs -> out/report-self-check.json
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const demoRoot = path.resolve(__dirname, "..");
const reportPath = path.join(demoRoot, "out", "report-self-check.json");
const SCENARIO_NAMES = ["shoe-rn", "edge-align", "identity", "sign", "probe", "walk-step", "collapse-return", "offzone-return"];
let report: any = null;

beforeAll(() => {
  const res = spawnSync(process.execPath, [path.join(demoRoot, "scripts", "self-check.mjs")], {
    cwd: demoRoot,
    encoding: "utf8",
    timeout: 600000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (!fs.existsSync(reportPath)) {
    throw new Error(`self-check report missing status=${res.status}\n${res.stderr || res.stdout}`);
  }
  if (res.status !== 0) {
    throw new Error(`self-check failed status=${res.status}\n${res.stderr || res.stdout}`);
  }
  report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
}, 620000);

describe("自研 self-check（确定性 / golden / 场景不变量）", () => {
  test("gen/destroy/ledger/scenarios 摘要确定且对齐自研 golden", () => {
    expect(report.ok).toBe(true);
    expect(report.implVersion).toBe("v311-self");
    expect(report.checks["sample cells frozen matches derived"]).toBe(true);
    expect(report.checks["sample coverage complete"]).toBe(true);
    expect(report.gen.blocks).toBe(48);
    expect(report.gen.deterministic).toBe(true);
    expect(report.gen.errors).toEqual([]);
    expect(report.loadedGolden).toBeTruthy();
    expect(report.gen.digest).toBe(report.loadedGolden.genDigest);
    for (const d of ["bay", "sakura", "neon"]) expect(report.gen.perDistrict[d]).toBe(16);
    expect(report.destroy.blocks).toBe(6);
    expect(report.destroy.snapshotsPerBlock).toBe(124);
    expect(report.destroy.all124).toBe(true);
    expect(report.destroy.deterministic).toBe(true);
    expect(report.destroy.errors).toEqual([]);
    expect(report.destroy.digest).toBe(report.loadedGolden.destroyDigest);
    expect(report.ledger.ok).toBe(true);
    expect(report.ledger.entityStateFields).toBe(12);
    expect(report.ledger.digest).toBe(report.loadedGolden.ledgerDigest);
    expect(Object.keys(report.ledger.entries).sort()).toEqual(["collapsed", "partial", "pristine"]);
    expect(report.scenarios.ok).toBe(true);
    expect(report.scenarios.deterministic).toBe(true);
    expect(Object.keys(report.loadedGolden.scenarioDigests).sort()).toEqual([...SCENARIO_NAMES].sort());
    expect(report.checks["scenarios match golden"]).toBe(true);
    expect(report.assets.ok).toBe(true);
  });

  test("M4 8 场景不变量 + collapse-return / offzone-return 细节", () => {
    const names = SCENARIO_NAMES;
    expect(Object.keys(report.scenarios.per).sort()).toEqual([...names].sort());
    for (const name of names) {
      expect(report.scenarios.per[name].ok).toBe(true);
      expect(report.scenarios.per[name].error).toBeNull();
      expect(report.scenarios.per[name].digest).toBe(report.loadedGolden.scenarioDigests[name]);
    }
    const identity = report.scenarios.per.identity.detail;
    expect(identity.fieldMismatches).toEqual([]);
    expect(identity.commonKeys).toBeGreaterThan(0);
    expect(identity.builds.length).toBe(5);
    for (const v of identity.builds) {
      expect(v.styleEqualsSpec).toBe(true);
      expect(v.variantEqualsSpec).toBe(true);
      expect(v.designEqualsSpec).toBe(true);
      expect(v.kindEqualsSpec).toBe(true);
      expect(v.partsSeqEqual).toBe(true);
    }
    const sign = report.scenarios.per.sign.detail;
    expect(sign.retailDerived).toBe(true);
    expect(sign.signParts).toBeGreaterThan(0);
    expect(sign.signColorHex).toMatch(/^0x[0-9a-f]{6}$/);
    expect(["0xffffff", "0x000000", "none"]).not.toContain(sign.signColorHex);

    const collapse = report.scenarios.per["collapse-return"].detail;
    expect(collapse.partsAlive).toBe(0);
    expect(collapse.failed).toBe(0);
    expect(collapse.done).toBe(true);
    expect(collapse.rubbleMounds ?? collapse.rubbleLive).toBeGreaterThan(0);
    expect(collapse.mound).toBe(true);
    expect(collapse.reentry.ruinOrderSame).toBe(true);
    expect(collapse.reentry.partsAlive).toBe(0);
    const offzone = report.scenarios.per["offzone-return"].detail;
    expect(offzone.ledgerCollapsed).toBe(true);
    expect(offzone.offZoneActive).toBe(0);
    expect(offzone.reentry.ruin).toBe(true);
    expect(offzone.reentry.rubbleMounds).toBe(1);
    expect(offzone.reentry.mound).toBe(true);
  });
});
