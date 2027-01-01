// bug-files: demos/v3-1-1-demo/src/core/v2Destruction.ts, demos/v3-1-1-demo/src/core/levels.ts
// test-change: B2 M1-B L3 forceScale 4.5（forceSize 450）迁移
import {
  HP_TREE_PROP,
  HP_BUILDING,
  HP_BUILDING_BIG,
  DEFENSE_MIDDLE,
  DEFENSE_CLAMP_MAX,
  RUIN_HEIGHT,
  DISAPPEAR_LOOPS,
  MAX_FORCE,
  MAX_FORCE_THRESHOLD,
  NONE_ARMOR,
  computeDamageV2,
  computeHpV2,
  applyHitV2,
  initialHpOf,
  isBigBuildingEntity,
  forceSizeForLevel,
  destructionMetaOf,
} from "../src/core/v2Destruction";
import { LEVEL_SPECS } from "../src/core/levels";

describe("破坏系统对齐 v2（公式对拍与差异登记）", () => {
  test("v2 常量与源码一致", () => {
    expect(HP_TREE_PROP).toBe(200);
    expect(HP_BUILDING).toBe(800);
    expect(HP_BUILDING_BIG).toBe(1600);
    expect(DEFENSE_MIDDLE).toBe(0.16);
    expect(DEFENSE_CLAMP_MAX).toBe(0.95);
    expect(RUIN_HEIGHT).toBe(1);
    expect(DISAPPEAR_LOOPS).toBe(1000);
    expect(MAX_FORCE).toBe(1e12);
    expect(MAX_FORCE_THRESHOLD).toBe(1e10);
    expect(NONE_ARMOR).toEqual({ armorRatio: 0, armorStrength: 0 });
    expect(initialHpOf("tree")).toBe(200);
    expect(initialHpOf("prop")).toBe(200);
    expect(initialHpOf("building")).toBe(800);
    expect(initialHpOf("building", true)).toBe(1600);
    expect(isBigBuildingEntity({ big: true })).toBe(true);
    expect(isBigBuildingEntity({ big: false })).toBe(false);
    expect(isBigBuildingEntity({ buildingId: "building_1_2_2_3" })).toBe(true);
    expect(isBigBuildingEntity({ buildingId: "building_1_2_2_1" })).toBe(false);
  });

  test("computeDamageV2 与 v2 _computeDamage 手算逐项一致（含 clamp/armor/piercing）", () => {
    // 1) 无甲、defense=0.16：1000 * 0.84 = 840
    expect(
      computeDamageV2({
        defenseFactor: 0.16,
        armorRatio: 0,
        armorStrength: 0,
        forceSize: 1000,
        armorPiercingForceRatio: 0,
      }),
    ).toBe(840);
    // 2) armorRatio=0.5、armorStrength=20：((500-20)+500)*0.84=823.2 -> round 823
    expect(
      computeDamageV2({
        defenseFactor: 0.16,
        armorRatio: 0.5,
        armorStrength: 20,
        forceSize: 1000,
        armorPiercingForceRatio: 0,
      }),
    ).toBe(823);
    // 3) piercing=0.3：common=700,ap=300；((350-20)+350+300)*0.84=823.2 -> 823
    expect(
      computeDamageV2({
        defenseFactor: 0.16,
        armorRatio: 0.5,
        armorStrength: 20,
        forceSize: 1000,
        armorPiercingForceRatio: 0.3,
      }),
    ).toBe(823);
    // 4) piercing=0.5：common=500,ap=500；((250-20)+250+500)*0.84=823.2 -> 823
    //    改用 defenseFactor=0.5 拉开：823.2 之前的 980 基础 *0.5 = 490
    expect(
      computeDamageV2({
        defenseFactor: 0.5,
        armorRatio: 0.5,
        armorStrength: 20,
        forceSize: 1000,
        armorPiercingForceRatio: 0.5,
      }),
    ).toBe(490);
    // 5) defenseFactor 超界 clamp 到 0.95：1000*0.05=50
    expect(
      computeDamageV2({
        defenseFactor: 2,
        armorRatio: 0,
        armorStrength: 0,
        forceSize: 1000,
        armorPiercingForceRatio: 0,
      }),
    ).toBe(50);
    expect(
      computeDamageV2({
        defenseFactor: -1,
        armorRatio: 0,
        armorStrength: 0,
        forceSize: 1000,
        armorPiercingForceRatio: 0,
      }),
    ).toBe(1000);
    // 6) armorRatio/piercing 超界 clamp 到 [0,1]：ratio=5 -> 1，piercing=2 -> 1
    expect(
      computeDamageV2({
        defenseFactor: 0.16,
        armorRatio: 5,
        armorStrength: 0,
        forceSize: 1000,
        armorPiercingForceRatio: 2,
      }),
    ).toBe(840);
    // 7) 伤害不为负：armorStrength 抵消后 0
    expect(
      computeDamageV2({
        defenseFactor: 0.16,
        armorRatio: 0,
        armorStrength: 5000,
        forceSize: 100,
        armorPiercingForceRatio: 0,
      }),
    ).toBe(84);
    expect(
      computeDamageV2({
        defenseFactor: 0.95,
        armorRatio: 0,
        armorStrength: 0,
        forceSize: 0,
        armorPiercingForceRatio: 0,
      }),
    ).toBe(0);
  });

  test("computeHpV2 满力阈值分支与下限", () => {
    expect(computeHpV2(800, 300, 100)).toBe(500);
    expect(computeHpV2(800, 900, 100)).toBe(0);
    expect(computeHpV2(800, 300, MAX_FORCE_THRESHOLD)).toBe(0);
    expect(computeHpV2(800, 300, MAX_FORCE / 100 + 1)).toBe(0);
    expect(computeHpV2(800, 300, MAX_FORCE_THRESHOLD - 1)).toBe(500);
    expect(computeHpV2(200, Number.POSITIVE_INFINITY, 100)).toBe(200);
    expect(computeHpV2(0, 10, 100)).toBe(0);
  });

  test("applyHitV2：建筑 800/1600 累计受击（树/prop 常量保留供 v2 对拍）", () => {
    const treeHit = applyHitV2(
      { kind: "tree", hp: 200, maxHp: 200, collapsed: false },
      { forceSize: 100 },
    );
    expect(treeHit.damage).toBe(84);
    expect(treeHit.hp).toBe(116);
    expect(treeHit.collapsed).toBe(false);
    expect(treeHit.stage).toBe("stressing");
    expect(treeHit.timeScalar).toBeGreaterThanOrEqual(1);
    const treeDead = applyHitV2(
      { kind: "tree", hp: 116, maxHp: 200, collapsed: false, stage: "stressing" },
      { forceSize: 2000 },
    );
    expect(treeDead.hp).toBe(0);
    expect(treeDead.collapsed).toBe(true);
    expect(treeDead.stage).toBe("destroyed");

    const b1 = applyHitV2(
      { kind: "building", hp: 800, maxHp: 800, collapsed: false },
      { forceSize: 500 },
    );
    expect(b1.damage).toBe(420);
    expect(b1.hp).toBe(380);
    const b2 = applyHitV2(
      { kind: "building", hp: b1.hp, maxHp: 800, collapsed: false, stage: b1.stage },
      { forceSize: 500 },
    );
    expect(b2.hp).toBe(0);
    expect(b2.collapsed).toBe(true);
    expect(b2.stage).toBe("destroyed");

    const big = applyHitV2(
      { kind: "building", hp: 1600, maxHp: 1600, collapsed: false },
      { forceSize: 1000 },
    );
    expect(big.hp).toBe(760);
    const prop = applyHitV2(
      { kind: "prop", hp: 200, maxHp: 200, collapsed: false },
      { forceSize: 100 },
    );
    expect(prop.hp).toBe(116);
    const fullForce = applyHitV2(
      { kind: "building", hp: 800, maxHp: 800, collapsed: false },
      { forceSize: 1000, originForce: 1e10 },
    );
    expect(fullForce.hp).toBe(0);
    expect(fullForce.collapsed).toBe(true);
  });

  test("forceScale 差异表与 destructionMeta 暴露", () => {
    expect([3, 4].map((lv) => forceSizeForLevel(lv as 3 | 4, 100))).toEqual([450, 2700]);
    for (const spec of LEVEL_SPECS) {
      const meta = destructionMetaOf(spec.level);
      expect(meta.model).toBe("v2");
      expect(meta.forceScale).toBe(spec.forceScale);
      expect(meta.hpTree).toBe(200);
      expect(meta.hpBuilding).toBe(800);
      expect(meta.hpBuildingBig).toBe(1600);
      expect(meta.defense).toBe(0.16);
      expect(meta.ruinHeight).toBe(1);
      expect(meta.differenceTable.length).toBeGreaterThanOrEqual(6);
      const items = meta.differenceTable.map((r) => r.item);
      expect(items.some((x) => x.includes("碎砖"))).toBe(true);
      expect(items.some((x) => x.includes("废墟"))).toBe(true);
      expect(items.some((x) => x.includes("树"))).toBe(true);
      expect(items.some((x) => x.includes("烟尘"))).toBe(true);
      const trigger = meta.differenceTable.find((r) => r.item.includes("触发"));
      expect(trigger).toBeDefined();
      if (trigger) {
        if (spec.level === 4) expect(trigger.l4).toContain("×27");
      }
    }
  });
});
