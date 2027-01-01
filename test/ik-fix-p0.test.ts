// bug-files: demos/v3-1-1-demo/src/render/hugeView.ts demos/v3-1-1-demo/src/mmd/mmdAsset.ts
import { spawnSync } from "node:child_process";
import * as path from "node:path";

interface IkProbeResult {
  ok: boolean;
  error?: string;
  driver?: string;
  ikSummary: Array<{ target: string; effector: string; links: string[] }>;
  missingBones: string[];
  blinkAvailable: boolean;
  clips: number;
  vmdRequests: string[];
  legTracks: string[];
  boneMotion: Array<{ name: string; motion: number }>;
  targetMotion: number;
  drivenMotion: number;
  legResidualMax: number;
  legResidualIdleMax: number;
  legResidualScaledMax: number;
  scaledHeight: number;
  frames: number;
  boneCount: number;
}

const DEMO_ROOT = path.resolve(__dirname, "..");

function runLegIkProbe(): IkProbeResult {
  const proc = spawnSync(
    process.execPath,
    [path.join(DEMO_ROOT, "scripts", "p0-leg-ik-probe.mjs")],
    { cwd: DEMO_ROOT, encoding: "utf8", timeout: 240000, maxBuffer: 16 * 1024 * 1024 },
  );
  const stdout = String(proc.stdout ?? "");
  const line = stdout
    .split(/\r?\n/)
    .find((l) => l.startsWith("P0_IK_RESULT "));
  if (!line) {
    throw new Error(
      `p0-leg-ik-probe: no P0_IK_RESULT (status=${proc.status}) stderr=${String(proc.stderr ?? "").slice(0, 1000)}`,
    );
  }
  return JSON.parse(line.slice("P0_IK_RESULT ".length)) as IkProbeResult;
}

jest.setTimeout(300000);

describe("SF-1 P0：Baixi 程序化腿 IK 生产链路（loadBaixi + HugeView）", () => {
  let result: IkProbeResult;

  beforeAll(() => {
    result = runLegIkProbe();
  }, 300000);

  test("Baixi 必需骨齐全、模型 IK 定义可列举且 blink 缺口登记", () => {
    expect(result.ok).toBe(true);
    expect(result.missingBones).toEqual([]);
    expect(result.ikSummary.length).toBeGreaterThanOrEqual(2);
    expect(result.ikSummary.some((ik) => ik.links.some((l) => l.includes("ひざ")))).toBe(true);
    expect(result.blinkAvailable).toBe(false);
  });

  test("walk 60 帧腿链被程序化 IK 驱动（boneMotion/targetMotion/drivenMotion）", () => {
    expect(result.frames).toBeGreaterThanOrEqual(60);
    expect(result.targetMotion).toBeGreaterThan(0.01);
    expect(result.drivenMotion).toBeGreaterThan(0.5);
    expect(result.boneMotion.some((b) => b.motion > 0.1)).toBe(true);
  });

  test("walk 60 帧腿 IK 残差收敛（max < 2.0）", () => {
    console.log("[p0-ik] legResidualMax=" + result.legResidualMax);
    expect(result.legResidualMax).toBeLessThan(2.0);
  });

  test("零 VMD：driver=ik / clips=0 / vmdRequests=0 / legTracks 为空", () => {
    expect(result.driver).toBe("ik");
    expect(result.clips).toBe(0);
    expect(result.vmdRequests).toEqual([]);
    expect(result.legTracks).toEqual([]);
  });

  test("idle 30 帧 IK 仍收敛（max < 2.0）", () => {
    console.log("[p0-ik] legResidualIdleMax=" + result.legResidualIdleMax);
    expect(result.legResidualIdleMax).toBeLessThan(2.0);
  });

  test("切高度 150 后 walk 60 帧 IK 仍收敛", () => {
    expect(result.scaledHeight).toBe(150);
    expect(result.legResidualScaledMax).toBeLessThan((2.0 * 150) / 44);
  });
});
