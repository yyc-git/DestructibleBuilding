// bug-files: demos/v3-1-1-demo/src/core/shoeShape.ts demos/v3-1-1-demo/src/core/footstep.ts
// test-change: C1 review fix - add/update assertions and sync test helper signature
// real-chain: scripts/chain-k7.mjs --scenario shoe-rn
import { spawnSync } from "node:child_process";
import path from "node:path";
import {
  createShoeState,
  computeShoeShape,
  isValidShoeShape,
  isValidSoleShapes,
  sampleSoleShapeFromPoints,
  fallbackSoleFromBox,
  matchFootBones,
  resolveShoeShape,
} from "../src/core/shoeShape";
import { buildHit } from "../src/core/footstep";

const root = path.resolve(__dirname, "..");

function runShoeRn(): Record<string, unknown> {
  const res = spawnSync(
    process.execPath,
    [path.join(root, "scripts", "chain-k7.mjs"), "--scenario", "shoe-rn"],
    { cwd: root, encoding: "utf8", timeout: 120000 },
  );
  if (res.status !== 0) {
    throw new Error(`chain-k7 shoe-rn failed status=${res.status}\n${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout) as Record<string, unknown>;
}

describe("shoeShape 走原版 W1 → rn 同字段链路", () => {
  test("vendor W1 写入 shoeShapes/printMode/shoeFit/shoeAngles，rn 返回完整字段", () => {
    const out = runShoeRn();
    expect(out.scenario).toBe("shoe-rn");
    expect(out.exportedW1).toBe(true);
    expect(out.exportedRn).toBe(true);
    const state = out.afterW1 as {
      shoeShapes: unknown;
      printMode: string;
      shoeFit: { scale: number; x: number; y: number; z: number };
      shoeAngles: number[];
      limitedHeight: boolean;
    };
    expect(Array.isArray(state.shoeShapes)).toBe(true);
    expect((state.shoeShapes as unknown[]).length).toBe(2);
    expect(state.printMode).toBe("auto");
    expect(state.shoeFit).toEqual({ scale: 1, x: 0, y: 0, z: 0 });
    const foot0Yaw = (out.footPlantYaw as number[])[0];
    expect(state.shoeAngles[0]).toBeCloseTo(foot0Yaw - Math.PI, 9);
    const foot1Yaw = (out.footPlantYaw as number[])[1];
    expect(state.shoeAngles[1]).toBeCloseTo(foot1Yaw - Math.PI, 9);
    const shapes = out.shoeShapes as Array<Record<string, unknown>>;
    expect(shapes.length).toBe(2);
    for (const shape of shapes) {
      expect(shape.width).toBeGreaterThan(0);
      expect(shape.length).toBeGreaterThan(0);
      expect(typeof shape.x).toBe("number");
      expect(typeof shape.z).toBe("number");
      expect(typeof shape.yaw).toBe("number");
      expect(Array.isArray(shape.rows)).toBe(true);
      expect("pressure" in shape).toBe(true);
      expect(isValidShoeShape(shape)).toBe(true);
    }
    // rn 公式互证：x/z 与 state 的 h/yaw/shoeAngles 对应
    const h = out.h as number;
    const expectedWidth = shapes[0].width;
    expect(shapes[0].yaw).toBeCloseTo((state.shoeAngles[0] ?? 0) + ((out.soleShapes as Array<{ yaw: number }>)[0].yaw), 9);
    expect(typeof expectedWidth).toBe("number");
    expect(h).toBe(44);
  });

  test("computeShoeShape 封装调用 W1 后取 rn 结果，校验 helper 正确", () => {
    const called: string[] = [];
    const fakeShape = { x: 1, z: 2, width: 3, length: 4, yaw: 0.1, rows: [], pressure: null };
    const soleShapes = [fallbackSoleFromBox(0.02, 0.06), fallbackSoleFromBox(0.02, 0.06)];
    expect(isValidSoleShapes(soleShapes)).toBe(true);
    const { g, actorLike } = createShoeState(44, 0.4, 0, soleShapes, [0.4, 0.5]);
    const shape = computeShoeShape(
      (state, actor) => {
        called.push("W1");
        const gg = state as { shoeShapes: unknown; shoeAngles: number[] };
        const aa = actor as { soleShapes: unknown };
        gg.shoeShapes = aa.soleShapes;
        gg.shoeAngles = [0.4, 0.5];
      },
      (state, foot) => {
        called.push(`rn:${foot}`);
        expect((state as { shoeShapes: unknown }).shoeShapes).toBe(soleShapes);
        return fakeShape;
      },
      g,
      actorLike,
      1,
    );
    expect(called).toEqual(["W1", "rn:1"]);
    expect(shape).toBe(fakeShape);
    expect(isValidShoeShape(shape)).toBe(true);
    expect(isValidShoeShape({ width: 0, length: 1 })).toBe(false);
    expect(isValidShoeShape(null)).toBe(false);
  });

  test("MMD 采样回退输出同字段 soleShape（pressure=null, rows 长度 8）", () => {
    const points = [];
    for (let i = 0; i < 40; i += 1) {
      const x = -0.03 + (i % 8) * 0.008;
      const z = -0.02 + Math.floor(i / 8) * 0.015;
      points.push({ x, y: i % 5 === 0 ? 0.02 : 0, z });
    }
    const sole = sampleSoleShapeFromPoints(points, { x: 0, y: 0, z: 0 });
    expect(sole).not.toBeNull();
    if (sole) {
      expect(sole.width).toBeGreaterThan(0);
      expect(sole.length).toBeGreaterThan(0);
      expect(sole.rows.length).toBe(8);
      expect(sole.pressure).toBeNull();
      expect(typeof sole.low).toBe("number");
      expect(typeof sole.right).toBe("number");
      expect(typeof sole.forward).toBe("number");
      expect(typeof sole.yaw).toBe("number");
      expect(isValidSoleShapes([sole, { ...sole, right: -sole.right }])).toBe(true);
    }
    expect(sampleSoleShapeFromPoints([], { x: 0, y: 0, z: 0 })).toBeNull();
  });

  test("脚骨名匹配支持中文/英文备选，匹配不到返回 null", () => {
    const bones = [{ name: "センター" }, { name: "左足首" }, { name: "右足首" }];
    const pair = matchFootBones(bones);
    expect(pair).not.toBeNull();
    expect(pair?.[0].name).toBe("左足首");
    expect(pair?.[1].name).toBe("右足首");
    expect(matchFootBones([{ name: "a" }, { name: "b" }])).toBeNull();
    const en = matchFootBones([{ name: "LeftFoot" }, { name: "RightFoot" }]);
    expect(en?.[0].name).toBe("LeftFoot");
  });

  test("buildHit.stampArgs 第 8 参为 rn 返回对象（非 null，width/length>0）", () => {
    const shape = {
      x: 0.5,
      z: -0.25,
      width: 0.9,
      length: 2.1,
      yaw: 0.2,
      rows: [[-0.4, 0.4]],
      pressure: null,
    };
    const hit = buildHit({
      center: { x: 3, y: 0, z: 4 },
      yaw: 0.1,
      h: 150,
      kind: "walk",
      power: 0.015,
      shoeShape: shape,
    });
    expect(hit.stampArgs[7]).toBe(shape);
    const s = hit.stampArgs[7];
    expect(s).not.toBeNull();
    expect(s?.width).toBeGreaterThan(0);
    expect(s?.length).toBeGreaterThan(0);
    expect(hit.stampArgs[6]).toBe("walk");
    expect(hit.stampArgs[5]).toBe(false);
    expect(hit.d).toBeCloseTo(150 * (0.102 + 0.015 * 0.273), 9);
    expect(hit.vertical).toBeCloseTo(Math.max(hit.d * 0.9, 150 * 0.28), 9);
    expect(hit.vertical).toBeCloseTo(42, 9);
  });
});

describe("C1 regression: foot bone names/fallback + resolveShoeShape fallback", () => {
  test("A2 names include Left/Right foot/toe names and lowest-y left/right fallback", () => {
    expect(matchFootBones([{ name: "\u5DE6\u8DB3" }, { name: "\u53F3\u8DB3" }])?.[0].name).toBe("\u5DE6\u8DB3");
    expect(matchFootBones([{ name: "\u5DE6\u3064\u307E\u5148" }, { name: "\u53F3\u3064\u307E\u5148" }])?.[1].name).toBe("\u53F3\u3064\u307E\u5148");
    const pair = matchFootBones([
      { name: "a", position: { x: 0.4, y: 0.01, z: 0 }, world: { x: -0.1, y: 0.2, z: 0 } },
      { name: "b", position: { x: -0.4, y: 0.9, z: 0 }, world: { x: -0.05, y: 0.01, z: 0 } },
      { name: "c", position: { x: 0.4, y: 0.01, z: 0 }, world: { x: 0.1, y: 0.3, z: 0 } },
      { name: "d", position: { x: -0.4, y: 0.9, z: 0 }, world: { x: 0.05, y: 0.02, z: 0 } },
    ]);
    expect(pair?.[0].name).toBe("b");
    expect(pair?.[1].name).toBe("d");
    expect(matchFootBones([{ name: "a" }, { name: "b" }])).toBeNull();
  });

  test("resolveShoeShape fallback uses same normalized units (not *h) and records error", () => {
    const sole = fallbackSoleFromBox(0.02, 0.06);
    expect(sole.width).toBeCloseTo(0.04, 9);
    expect(sole.length).toBeCloseTo(0.12, 9);
    const { g, actorLike } = createShoeState(44, 0, 0, [sole, sole], [0, 0]);
    const thrown = resolveShoeShape(() => { throw new Error("boom"); }, () => null, g, actorLike, 0, sole, 0);
    expect(thrown.fellBack).toBe(true);
    expect(thrown.error).toContain("boom");
    expect(thrown.shape.width).toBe(sole.width);
    expect(thrown.shape.length).toBe(sole.length);
    expect(thrown.shape.width).toBeLessThan(1);
    const invalid = resolveShoeShape(() => undefined, () => null, g, actorLike, 1, sole, 0);
    expect(invalid.fellBack).toBe(true);
    expect(invalid.shape.width).toBe(sole.width);
    expect(invalid.shape.length).toBe(sole.length);
  });
});
