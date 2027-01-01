import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { beginWalkHold, createPlayerState, createSkillState, tickPlayer } from "../src/ik";

interface CoreProbeReport {
  ok: boolean;
  checks: Array<{ name: string; ok: boolean; detail: unknown }>;
  detail?: { checks?: Array<{ name: string; ok: boolean; detail: unknown }>; core?: Record<string, unknown> };
}

const DEMO_ROOT = path.resolve(__dirname, "..");

function runCoreProbe(): CoreProbeReport {
  const outFile = path.join(DEMO_ROOT, "out", "report-ik-core-probe.json");
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const proc = spawnSync(
    process.execPath,
    [path.join(DEMO_ROOT, "scripts", "ik-core-probe.mjs")],
    {
      cwd: DEMO_ROOT,
      encoding: "utf8",
      timeout: 300000,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, PROBE_OUT: outFile },
    },
  );
  if (!fs.existsSync(outFile)) {
    throw new Error(
      `ik-core-probe: report missing (status=${proc.status}) stderr=${String(proc.stderr ?? "").slice(0, 1000)}`,
    );
  }
  return JSON.parse(fs.readFileSync(outFile, "utf8")) as CoreProbeReport;
}

jest.setTimeout(360000);

describe("ik-core 参数注入与阶段边界", () => {
  let report: CoreProbeReport;

  beforeAll(() => {
    report = runCoreProbe();
  }, 360000);

  test("纯层 createSkillState 接受 h/worldBoundary/walkSpeedFactor 注入且 walk 不丢字段", () => {
    const state = createSkillState({
      h: 1200,
      yaw: -Math.PI,
      worldBoundary: 49048.8,
      walkSpeedFactor: 3.2,
    });
    expect(state.h).toBe(1200);
    expect(state.worldBoundary).toBe(49048.8);
    expect(state.walkSpeedFactor).toBe(3.2);
    const walking = beginWalkHold(state, { direction: { x: 0, z: -1 } });
    const out = tickPlayer(walking, createPlayerState({ yaw: walking.yaw }), 1 / 60);
    expect(out.state.h).toBe(1200);
    expect(out.state.worldBoundary).toBe(49048.8);
    expect(out.state.walkSpeedFactor).toBe(3.2);
  });

  test("focus(20000,0) 不被 158 夹 + L3 h=200 注入与 advance 收敛", () => {
    expect(report.ok).toBe(true);
    const checks = report.checks || [];
    const focus = checks.find((c) => c.name.includes("focus(20000,0)"));
    const l3 = checks.find((c) => c.name.includes("L3 h=200"));
    expect(focus?.ok).toBe(true);
    expect(l3?.ok).toBe(true);
  });

  test("setLevel(4) 后 h=1200 / worldBoundary / walkSpeedFactor 注入 + advance 收敛", () => {
    expect(report.ok).toBe(true);
    const checks = report.checks || [];
    const l4 = checks.find((c) => c.name.includes("setLevel(4)"));
    const l4walk = checks.find((c) => c.name.includes("L4 h=1200"));
    expect(l4?.ok).toBe(true);
    expect(l4walk?.ok).toBe(true);
  });
});
