/** v2 破坏公式/常量纯 TS 移植（只读参考 the v2 scene code，不改 v2 包）。 */
import { specOf, type DemoLevel } from "./levels.ts";

export const HP_TREE_PROP = 200;
export const HP_BUILDING = 800;
export const HP_BUILDING_BIG = 1600;
export const DEFENSE_MIDDLE = 0.16;
export const DEFENSE_CLAMP_MAX = 0.95;
export const RUIN_HEIGHT = 1;
export const DISAPPEAR_LOOPS = 1000;
export const MAX_FORCE = 1e12;
export const MAX_FORCE_DIVISOR = 100;
export const MAX_FORCE_THRESHOLD = MAX_FORCE / MAX_FORCE_DIVISOR;
export const BIG_BUILDING_IDS: readonly string[] = ["building_1_2_2_3", "building_1_2_2_4"];

/** v2 getNoneArmorData() = [armorType.Light, armorRatio.None(0), armorStrength.Zero(0)] */
export const NONE_ARMOR = { armorRatio: 0, armorStrength: 0 } as const;

export interface DamageParams {
  defenseFactor: number;
  armorRatio: number;
  armorStrength: number;
  forceSize: number;
  armorPiercingForceRatio: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

/** 对应 DamageUtils.ts:1216-1265 `_computeDamage`（含 0..0.95 / 0..1 clamp）。 */
export function computeDamageV2(p: DamageParams): number {
  const defenseFactor = clamp(p.defenseFactor, 0, DEFENSE_CLAMP_MAX);
  const armorRatio = clamp(p.armorRatio, 0, 1);
  const armorPiercingForceRatio = clamp(p.armorPiercingForceRatio, 0, 1);
  const commonForceSize = p.forceSize * (1 - armorPiercingForceRatio);
  const armorPiercingForceSize = p.forceSize * armorPiercingForceRatio;
  const inside =
    Math.max(commonForceSize * armorRatio - p.armorStrength, 0) +
    commonForceSize * (1 - armorRatio) +
    armorPiercingForceSize;
  return Math.max(Math.round(inside * (1 - defenseFactor)), 0);
}

/** 对应 DamageUtils.ts:1267-1277 `computeHp` + `isNotMaxForce`（:1435-1443）。 */
export function computeHpV2(hp: number, damage: number, originForce: number): number {
  const notMaxForce = originForce < MAX_FORCE / MAX_FORCE_DIVISOR;
  if (!notMaxForce) return 0;
  if (!Number.isFinite(hp - damage)) return hp;
  return Math.max(hp - damage, 0);
}

export type V2EntityKind = "building" | "tree" | "prop";
export type V2Stage = "stressing" | "destroying" | "destroyed";

export interface V2DamageState {
  kind: V2EntityKind;
  hp: number;
  maxHp: number;
  collapsed: boolean;
  stage?: V2Stage;
}

export interface V2Hit {
  forceSize: number;
  originForce?: number;
  defenseFactor?: number;
  armorRatio?: number;
  armorStrength?: number;
  armorPiercingForceRatio?: number;
}

export interface V2HitResult extends V2DamageState {
  damage: number;
  timeScalar: number;
}

const BASE_HP: Record<V2EntityKind, number> = {
  building: HP_BUILDING,
  tree: HP_TREE_PROP,
  prop: HP_TREE_PROP,
};
const BIG_HP: Record<V2EntityKind, number> = {
  building: HP_BUILDING_BIG,
  tree: HP_TREE_PROP,
  prop: HP_TREE_PROP,
};

export function initialHpOf(kind: V2EntityKind, big = false): number {
  return big ? BIG_HP[kind] : BASE_HP[kind];
}

export function isBigBuildingId(id: string | undefined): boolean {
  return typeof id === "string" && BIG_BUILDING_IDS.includes(id);
}

/** v2 口径：实体携带 big 标记（来自 procResourceId/资产命名，非 demo 自造 floors>=7）。 */
export function isBigBuildingEntity(entity: { big?: boolean; buildingId?: string }): boolean {
  return entity.big === true || isBigBuildingId(entity.buildingId);
}

/** 树/prop：HP200 → 应力抖动（保留 hp）→ 致命倾倒后 1000 帧消失（无废墟/碎片）；建筑：HP800/1600 → 碎砖→废墟盒+烟尘。 */
export function applyHitV2(state: V2DamageState, hit: V2Hit): V2HitResult {
  const defenseFactor = hit.defenseFactor ?? DEFENSE_MIDDLE;
  const armorRatio = hit.armorRatio ?? NONE_ARMOR.armorRatio;
  const armorStrength = hit.armorStrength ?? NONE_ARMOR.armorStrength;
  const armorPiercingForceRatio = hit.armorPiercingForceRatio ?? 0;
  const damage = computeDamageV2({
    defenseFactor,
    armorRatio,
    armorStrength,
    forceSize: hit.forceSize,
    armorPiercingForceRatio,
  });
  const originForce = hit.originForce ?? hit.forceSize;
  const hp = computeHpV2(state.hp, damage, originForce);
  const collapsed = hp <= 0;
  const stage: V2Stage | undefined = collapsed
    ? "destroyed"
    : damage > 0 || hp < state.maxHp
      ? "stressing"
      : state.stage;
  const damageRadio = state.maxHp > 0 ? Math.min(1, damage / state.maxHp) : 1;
  const timeScalar = Math.max(1 * damageRadio, 1);
  return {
    kind: state.kind,
    hp,
    maxHp: state.maxHp,
    collapsed,
    stage,
    damage,
    timeScalar,
  };
}

export function forceSizeForLevel(level: DemoLevel, rawImpactForce: number): number {
  return rawImpactForce * specOf(level).forceScale;
}

export interface DestructionDifferenceRow {
  item: string;
  v2: string;
  l1l3: string;
  l4: string;
  l5: string;
}

export interface DestructionMeta {
  model: "v2";
  forceScale: number;
  hpTree: number;
  hpBuilding: number;
  hpBuildingBig: number;
  defense: number;
  ruinHeight: number;
  differenceTable: DestructionDifferenceRow[];
}

const DIFFERENCE_TABLE: readonly DestructionDifferenceRow[] = [
  { item: "HP 树/prop", v2: "200", l1l3: "200", l4: "200", l5: "200" },
  { item: "HP 建筑/大", v2: "800/1600", l1l3: "800/1600", l4: "800/1600", l5: "800/1600" },
  { item: "伤害公式", v2: "_computeDamage+computeHp", l1l3: "同", l4: "同", l5: "同" },
  {
    item: "触发输入",
    v2: "武器/爆炸 forceData",
    l1l3: "demo 脚步适配 forceScale ×1~×7.5",
    l4: "forceScale ×27",
    l5: "forceScale ×273",
  },
  {
    item: "碎砖网格",
    v2: "bbox 网格全分辨率 + 每帧预算",
    l1l3: "全分辨率",
    l4: "碎砖减面档=1（每维 1/2，约 1/8）",
    l5: "碎砖减面档=2（每维 1/4，约 1/64）",
  },
  { item: "废墟盒", v2: "footprint×1m ruin 贴图", l1l3: "同（K7 collapsed 触发）", l4: "同", l5: "同" },
  { item: "树/prop", v2: "抖动/倾倒/消失（无废墟）", l1l3: "同", l4: "同", l5: "同（窗口外剔除，账本保留）" },
  { item: "烟尘", v2: "size=bbox, life 2000ms, speed5", l1l3: "同", l4: "同", l5: "同（可见时）" },
];

export function destructionMetaOf(level: DemoLevel): DestructionMeta {
  const spec = specOf(level);
  return {
    model: "v2",
    forceScale: spec.forceScale,
    hpTree: HP_TREE_PROP,
    hpBuilding: HP_BUILDING,
    hpBuildingBig: HP_BUILDING_BIG,
    defense: DEFENSE_MIDDLE,
    ruinHeight: RUIN_HEIGHT,
    differenceTable: DIFFERENCE_TABLE.map((row) => ({ ...row })),
  };
}
