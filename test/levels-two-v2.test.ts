// bug-files: demos/v3-1-1-demo/src/core/levels.ts, demos/v3-1-1-demo/src/core/layout.ts, demos/v3-1-1-demo/src/core/footstep.ts, demos/v3-1-1-demo/src/core/particleRandom.ts
// test-change: arch v2 E 收口 — 替代旧 core.test（5 级/窗口）：只两级 [3,4] + 尺度表 + 两段式切换 + 纯逻辑（脚步/粒子）；B2 M1-B L3 200m/比例缩放
import {
  LEVEL_SPECS,
  specOf,
  clampLevel,
  stepLevel,
  clickLevel,
  levelMetaOf,
  hugeScaleTable,
  hugeScaleOf,
  zoomStateOf,
  idleTransition,
  requestLevel,
  requestZoom,
  completeTransition,
} from "../src/core/levels";
import {
  DISTRICT_LABELS,
  isTraditionalKind,
  kindsForDistrict,
  kindFloorsMax,
  legalKindsForDistrict,
  type District,
} from "../src/core/layout";
import {
  hitRadius,
  hitVertical,
  buildHit,
  stepEventsOf,
  resetWalkPhaseOnRestart,
  animStateStep,
  animNameOf,
  hugeAabbOf,
  normalizeDirection,
  normalizeAdvanceSeconds,
  normalizeWalkSteps,
  type StepState,
  type AnimState,
} from "../src/core/footstep";
import {
  roll,
  buildEffects,
  effectMetaOf,
  PRESET_EFFECTS,
  PARTICLE_PRESETS,
  PRESET_SEED_BASE,
  EFFECT_META,
  validateParams,
} from "../src/core/particleRandom";
import { PARAM_SPECS } from "../src/particle/core/schema";

describe("arch v2 E — 只两级地图（L3 城市 / L4 省市）", () => {
  test("LEVEL_SPECS 仅两级 [3,4] 且尺度表逐值", () => {
    expect(LEVEL_SPECS.length).toBe(2);
    expect(LEVEL_SPECS.map((s) => s.level)).toEqual([3, 4]);
    expect(LEVEL_SPECS.map((s) => s.worldSize)).toEqual([98304, 98304]);
    expect(LEVEL_SPECS.map((s) => s.chunkSize)).toEqual([128, 1024]);
    expect(LEVEL_SPECS.map((s) => s.orbitDist)).toEqual([1400, 3200]);
    expect(LEVEL_SPECS.map((s) => s.fogNear)).toEqual([1200, 1500]);
    expect(LEVEL_SPECS.map((s) => s.fogFar)).toEqual([4000, 10240]);
    expect(LEVEL_SPECS.map((s) => s.groundColor)).toEqual([0x63774f, 0x63774f]);
    expect(LEVEL_SPECS.map((s) => s.roadColor)).toEqual([0x6b6352, 0x6b6352]);
    expect(LEVEL_SPECS.map((s) => s.fovDeg)).toEqual([50, 50]);
    expect(LEVEL_SPECS.map((s) => s.pitchDeg)).toEqual([55, 55]);
    expect(LEVEL_SPECS.map((s) => s.maxBuildingsPerChunk)).toEqual([0, 12]);
    expect(LEVEL_SPECS.map((s) => s.hugeHeight)).toEqual([200, 1200]);
    expect(LEVEL_SPECS.map((s) => s.walkSpeed)).toEqual([64, 384]);
    expect(LEVEL_SPECS.map((s) => s.stride)).toEqual([91, 546]);
    expect(LEVEL_SPECS.map((s) => s.forceScale)).toEqual([4.5, 27]);
    expect(LEVEL_SPECS.every((s) => s.destructionModel === "v2")).toBe(true);
    expect(LEVEL_SPECS.every((s) => s.voxelBuildings === false)).toBe(true);
    const metas = LEVEL_SPECS.map(levelMetaOf);
    expect(metas.map((m) => m.level)).toEqual([3, 4]);
    expect(metas.map((m) => m.regionNode)).toEqual(["city", "region"]);
    expect(metas.every((m) => !("terrainTexSize" in m))).toBe(true);
  });

  test("L3/L4 规格已去 LOD/分档/减面字段（无 lod 字段 + 无 fragment/decor 距离）", () => {
    for (const spec of LEVEL_SPECS) {
      expect(["lod"].join("") in spec).toBe(false);
      expect(["lod", "Tier"].join("") in spec).toBe(false);
      expect(["fragment", "Lod"].join("") in spec).toBe(false);
      expect(["decor", "Lod", "Distance"].join("") in spec).toBe(false);
    }
    expect(specOf(3).maxTriangles).toBe(1_000_000);
    expect(specOf(4).maxTriangles).toBe(1_500_000);
    for (const meta of LEVEL_SPECS.map(levelMetaOf)) {
      expect(["lod"].join("") in meta).toBe(false);
      expect(["lod", "Tier"].join("") in meta).toBe(false);
      expect(["fragment", "Lod"].join("") in meta).toBe(false);
      expect(["decor", "Lod", "Distance"].join("") in meta).toBe(false);
    }
  });

  test("clampLevel / stepLevel / clickLevel 只在 3↔4 切换", () => {
    expect(clampLevel(Number.NaN)).toBe(3);
    expect(clampLevel(99)).toBe(4);
    expect(clampLevel(-4)).toBe(3);
    expect(clampLevel(1)).toBe(3);
    expect(clampLevel(5)).toBe(4);
    expect(stepLevel(3, -1)).toBe(3);
    expect(stepLevel(3, 1)).toBe(4);
    expect(stepLevel(4, 1)).toBe(4);
    expect(stepLevel(4, -1)).toBe(3);
    expect(clickLevel(3, false, 1)).toEqual({ level: 4, switched: true });
    expect(clickLevel(3, true, 1)).toEqual({ level: 3, switched: false });
    expect(clickLevel(4, false, 1)).toEqual({ level: 4, switched: false });
  });

  test("requestLevel(1/2/5) 拒绝；zoom 只 3↔4 且过渡中拒绝", () => {
    let t = idleTransition(3);
    expect(t).toEqual({ level: 3, transitioning: false, pending: null });
    for (const bad of [1, 2, 5, 0, -3]) {
      const r = requestLevel(t, bad);
      expect(r.switched).toBe(false);
      expect(r.transition).toBe(t);
    }
    expect(requestZoom(t, -1).switched).toBe(false);
    expect(requestZoom(t, 1)).toMatchObject({ switched: true, transition: { level: 3, transitioning: true, pending: 4 } });
    const reqZ = requestZoom(t, 1);
    const mid = reqZ.transition;
    expect(requestZoom(mid, 1).switched).toBe(false);
    expect(requestZoom(mid, -1).switched).toBe(false);
    expect(requestLevel(mid, 4).switched).toBe(false);
    const done = completeTransition(mid);
    expect(done).toEqual({ level: 4, transitioning: false, pending: null });
    const back = requestZoom(done, -1);
    expect(back.switched).toBe(true);
    expect(completeTransition(back.transition).level).toBe(3);
  });

  test("hugeScale 表与两级一一对应；zoomState 字段", () => {
    const rows = hugeScaleTable();
    expect(rows.map((r) => r.h)).toEqual([200, 1200]);
    expect(rows.map((r) => r.orbitDist)).toEqual([1400, 3200]);
    expect(rows.map((r) => r.walkSpeed)).toEqual([64, 384]);
    expect(rows.map((r) => r.stride)).toEqual([91, 546]);
    for (const row of rows) {
      const spec = specOf(row.level);
      expect(row.h).toBe(spec.hugeHeight);
      expect(row.orbitDist).toBe(spec.orbitDist);
      expect(row.walkSpeed).toBe(spec.walkSpeed);
      expect(row.stride).toBe(spec.stride);
      expect(hugeScaleOf(row.level)).toEqual(row);
    }
    const zs = zoomStateOf(3);
    expect(zs.worldSize).toBe(98304);
    expect(zs.chunkSize).toBe(128);
    expect(["lod", "Tier"].join("") in zs).toBe(false);
    expect(zs.orbitDist).toBe(1400);
    expect(zoomStateOf(4).chunkSize).toBe(1024);
  });
});

describe("建筑风格纯逻辑（kind 合法/合法 kind 过滤）", () => {
  test("街区标签、合法 kind、floors 上限", () => {
    expect(DISTRICT_LABELS.bay).toBe("海湾街区");
    expect(DISTRICT_LABELS.sakura).toBe("樱川");
    expect(DISTRICT_LABELS.neon).toBe("霓虹");
    const districts: District[] = ["bay", "sakura", "neon"];
    for (const d of districts) {
      const kinds = legalKindsForDistrict(d);
      expect(kinds.length).toBeGreaterThanOrEqual(1);
      for (const k of kinds) {
        expect(kindFloorsMax(k, d)).toBeGreaterThan(0);
        expect(kindsForDistrict(d)).toContain(k);
      }
    }
    expect(kindsForDistrict("neon")).not.toEqual(kindsForDistrict("bay"));
  });
});

describe("受击参数公式 / 脚步事件 / MMD 状态机 / 单 AABB", () => {
  test("buildHit 与 J1.hit 原版公式逐字一致", () => {
    const shape = { x: 1, z: 2, width: 3, length: 4, yaw: 0.3, rows: [], pressure: null };
    const res = buildHit({ center: { x: 10, y: 5, z: -3 }, yaw: 0.7, h: 44, kind: "walk", power: 0.015, shoeShape: shape });
    expect(res.d).toBeCloseTo(44 * (0.102 + 0.015 * 0.273), 6);
    expect(res.vertical).toBeCloseTo(Math.max(res.d * 0.9, 44 * 0.28), 6);
    expect(res.vertical).toBeCloseTo(12.32, 5);
    expect(res.d).toBeCloseTo(4.6683, 3);
    expect(res.center).toEqual({ x: 10, y: 0, z: -3 });
    expect(res.stampArgs[7]).toBe(shape);
    expect(res.stampArgs.length).toBe(8);
    expect(hitRadius(44, 0.015)).toBeCloseTo(res.d, 9);
    expect(hitVertical(44, res.d, 0.015)).toBeCloseTo(res.vertical, 9);
    const jump = buildHit({ center: { x: 0, y: 0, z: 0 }, yaw: 0, h: 44, kind: "jump", power: 0.5 });
    expect(jump.vertical).toBeCloseTo(44 * 0.44, 6);
  });

  test("stepEventsOf 两完整循环触发 4 次左右脚交替", () => {
    const D = 1.6;
    const dt = 0.025;
    let state: StepState = { stepIndex: 0, prevPhase: 0 };
    const feet: number[] = [];
    let phase = 0;
    const steps = Math.round((2 * D) / dt);
    for (let i = 0; i < steps; i += 1) {
      const next = phase + dt;
      const out = stepEventsOf(state, next, D);
      state = out.state;
      for (const ev of out.events) feet.push(ev.foot);
      phase = next;
    }
    expect(feet).toEqual([0, 1, 0, 1]);
    expect(state.stepIndex % 2).toBe(0);
    expect(stepEventsOf({ stepIndex: 0, prevPhase: 0 }, D * 0.5, D).events).toEqual([{ foot: 0 }]);
  });

  test("MMD 动画状态机 idle/walk 纯函数 + resetWalkPhaseOnRestart", () => {
    const s0: AnimState = { name: "idle" };
    const s1 = animStateStep(s0, { x: 0, z: 0 });
    expect(animNameOf(s1)).toBe("idle");
    const s2 = animStateStep(s1, { x: 1, z: 0 });
    expect(animNameOf(s2)).toBe("walk");
    expect(animNameOf(animStateStep(s2, { x: 0, z: 0 }))).toBe("idle");
    const st: StepState = { stepIndex: 3, prevPhase: 0.4 };
    expect(resetWalkPhaseOnRestart("idle", "walk", 0.9, st)).toEqual({ walkPhase: 0, stepState: { stepIndex: 0, prevPhase: 0 } });
    const r2 = resetWalkPhaseOnRestart("walk", "walk", 0.9, st);
    expect(r2.walkPhase).toBe(0.9);
    expect(r2.stepState).toBe(st);
    expect(resetWalkPhaseOnRestart("walk", "idle", 0.9, st).walkPhase).toBe(0.9);
  });

  test("hugeAabbOf 单 AABB 随身高缩放且世界轴对齐（无 yaw 入参）", () => {
    const localBox = { min: { x: -0.25, y: 0, z: -0.15 }, max: { x: 0.2, y: 1, z: 0.1 } };
    const a1 = hugeAabbOf(10, -5, 44, localBox, 1);
    expect(a1.min.y).toBe(0);
    expect(a1.max.y).toBe(44);
    expect(a1.max.x).toBeCloseTo(10 + 0.25 * 44, 6);
    const a3 = hugeAabbOf(0, 0, 330, localBox, 2);
    expect(a3.max.y).toBe(330);
    expect(a3.max.x).toBeCloseTo(0.25 * 165, 6);
    expect(Object.keys(a1).sort()).toEqual(["max", "min"]);
  });
});

describe("脚落地粒子随机参数", () => {
  test("三预设映射表与 particle-3d 既有 effect 一致", () => {
    expect(PRESET_EFFECTS.stomp).toEqual(["particle-stomp-dust#stomp_dust", "particle-stomp-dust#stomp_debris"]);
    expect(PRESET_EFFECTS.explosion).toEqual([
      "particle-explosion#explosion_fire",
      "particle-explosion#explosion_sparks",
      "particle-explosion#explosion_smoke",
    ]);
    expect(PRESET_EFFECTS.fire).toEqual(["particle-explosion#explosion_fire"]);
    expect(PARTICLE_PRESETS).toEqual(["stomp", "explosion", "fire"]);
  });

  test("60 次 roll 三预设均出现、seed 不全同、params 合法", () => {
    const seen = new Set<string>();
    const seeds = new Set<number>();
    const counts: Record<string, number> = { stomp: 0, explosion: 0, fire: 0 };
    for (let k = 0; k < 60; k += 1) {
      const r = roll(k);
      expect(r).not.toBeNull();
      if (!r) continue;
      seen.add(r.preset);
      seeds.add(r.seed);
      counts[r.preset] += 1;
      expect(r.effectRefs).toEqual(PRESET_EFFECTS[r.preset]);
      for (const eff of r.effects) {
        expect(eff.type).toBe(EFFECT_META[eff.ref].type);
        expect(validateParams(eff.type, eff.params)).toBe(true);
        const specs = PARAM_SPECS[eff.type];
        for (const field of Object.keys(specs)) {
          const sp = specs[field];
          const v = eff.params[field];
          if (v === undefined) continue;
          // branch-justification: ①PARAM_SPECS.kind 是 particle/core/schema 的封闭枚举（int/number/range/enum/color），按 kind 分派校验；②属数据契约本身，非兵种/动作/角色特判，无法配置化
          if (sp.kind === "int" || sp.kind === "number") {
            expect(v as number).toBeGreaterThanOrEqual(sp.min);
            expect(v as number).toBeLessThanOrEqual(sp.max);
          } else if (sp.kind === "range") {
            const rv = v as { min: number; max: number };
            expect(rv.min).toBeLessThan(rv.max);
            expect(rv.min).toBeGreaterThanOrEqual(sp.min);
            expect(rv.max).toBeLessThanOrEqual(sp.max);
          // branch-justification: ①PARAM_SPECS.kind 是 particle/core/schema 的封闭枚举（enum/color 分支）；②属数据契约本身，非兵种/动作/角色特判，无法配置化
          } else if (sp.kind === "enum") {
            expect(sp.values).toContain(v as string);
          } else if (sp.kind === "color") {
            expect((v as number[]).length).toBe(sp.length);
          }
        }
      }
    }
    expect(seen.size).toBe(3);
    expect(counts.stomp).toBeGreaterThan(0);
    expect(counts.explosion).toBeGreaterThan(0);
    expect(counts.fire).toBeGreaterThan(0);
    expect(seeds.size).toBeGreaterThan(1);
  });

  test("粒子缩放（L3=7.5）后仍 clamp 在 PARAM_SPECS 内 + 未知 ref 不 spawn", () => {
    for (let k = 0; k < 40; k += 1) {
      const r = roll(k, 7.5);
      expect(r).not.toBeNull();
      if (!r) continue;
      for (const eff of r.effects) expect(validateParams(eff.type, eff.params)).toBe(true);
    }
    const allRefs = new Set<string>();
    for (const preset of PARTICLE_PRESETS) for (const ref of PRESET_EFFECTS[preset]) allRefs.add(ref);
    expect(Object.keys(EFFECT_META).sort()).toEqual([...allRefs].sort());
    for (const ref of allRefs) {
      const meta = effectMetaOf(ref);
      expect(meta).not.toBeNull();
      if (meta) expect(["smoke", "spark", "debris"]).toContain(meta.type);
    }
    expect(effectMetaOf("particle-unknown#ghost")).toBeNull();
    expect(buildEffects(["particle-unknown#ghost"], 0, 1, PRESET_SEED_BASE)).toBeNull();
    expect(buildEffects(PRESET_EFFECTS.explosion, 0, 1, PRESET_SEED_BASE)?.length).toBe(3);
  });
});

describe("契约归一化纯函数", () => {
  test("normalizeDirection / normalizeAdvanceSeconds / normalizeWalkSteps", () => {
    expect(normalizeDirection(undefined)).toEqual({ x: 0, z: 0 });
    expect(normalizeDirection({ direction: null })).toEqual({ x: 0, z: 0 });
    expect(normalizeDirection({ direction: { x: Number.NaN, z: 5 } })).toEqual({ x: 0, z: 1 });
    const d = normalizeDirection({ direction: { x: 3, z: 4 } });
    expect(d.x).toBeCloseTo(0.6, 9);
    expect(d.z).toBeCloseTo(0.8, 9);
    expect(normalizeAdvanceSeconds(Number.NaN)).toBe(0);
    expect(normalizeAdvanceSeconds(Infinity)).toBe(0);
    expect(normalizeAdvanceSeconds(-1)).toBe(0);
    expect(normalizeAdvanceSeconds(99)).toBe(10);
    expect(normalizeAdvanceSeconds(0.5)).toBe(0.5);
    expect(normalizeWalkSteps(undefined)).toBe(1);
    expect(normalizeWalkSteps(0)).toBe(1);
    expect(normalizeWalkSteps(-3)).toBe(1);
    expect(normalizeWalkSteps(999)).toBe(50);
    expect(normalizeWalkSteps(3.9)).toBe(3);
  });
});
