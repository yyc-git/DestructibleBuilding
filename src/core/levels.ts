/** 两级地图规格（L3/L4） + 巨大娘缩放表 + 级别切换状态机（engine-free）。 */
export type DemoLevel = 3 | 4;
export type RegionNode = "city" | "region";
export type DestructionModel = "v2";

export interface LevelSpec {
  level: DemoLevel;
  name: string;
  worldSize: number;
  cell: number;
  chunkSize: number;
  chunksPerSide: number;
  chunkRadius: number;
  maxChunks: number;
  maxBuildingsPerChunk: number;
  windowCellsSide: number;
  windowMeters: number;
  regionNode: RegionNode;
  maxVisibleBuildings: number;
  maxVisibleTrees: number;
  maxVisibleProps: number;
  maxVisibleRuins: number;
  maxFragmentCubes: number;
  voxelBuildings: boolean;
  forceScale: number;
  viewDistance: number;
  fogNear: number;
  fogFar: number;
  orbitDist: number;
  pitchDeg: number;
  fovDeg: number;
  cameraFar: number;
  skyColor: number;
  fogColor: number;
  groundColor: number;
  roadColor: number;
  maxDrawCalls: number;
  maxTriangles: number;
  maxTextures: number;
  maxGeometries: number;
  hugeHeight: number;
  walkSpeed: number;
  stride: number;
  particleScale: number;
  destructionModel: DestructionModel;
}

export const LEVEL_SPECS: readonly [LevelSpec, LevelSpec] = [
  {
    level: 3,
    name: "L3 城市（4 档 LOD + 视锥剔除）",
    worldSize: 98304,
    cell: 8,
    chunkSize: 128,
    chunksPerSide: 3,
    chunkRadius: 1,
    maxChunks: 9,
    maxBuildingsPerChunk: 0,
    windowCellsSide: 10,
    windowMeters: 320,
    regionNode: "city",
    maxVisibleBuildings: 100,
    maxVisibleTrees: 128,
    maxVisibleProps: 64,
    maxVisibleRuins: 128,
    maxFragmentCubes: 256,
    voxelBuildings: false,
    forceScale: 4.5,
    viewDistance: 3000,
    fogNear: 1200,
    fogFar: 4000,
    orbitDist: 1400,
    pitchDeg: 55,
    fovDeg: 50,
    cameraFar: 15000,
    skyColor: 0x6f97c0,
    fogColor: 0x8faac4,
    groundColor: 0x63774f,
    roadColor: 0x6b6352,
    maxDrawCalls: 120,
    maxTriangles: 1_000_000,
    maxTextures: 80,
    maxGeometries: 120,
    hugeHeight: 200,
    walkSpeed: 64,
    stride: 91,
    particleScale: 4.5,
    destructionModel: "v2",
  },
  {
    level: 4,
    name: "L4 省市（区域地块全画 256 cells + 16 provinces）",
    worldSize: 98304,
    cell: 16,
    chunkSize: 1024,
    chunksPerSide: 3,
    chunkRadius: 1,
    maxChunks: 9,
    maxBuildingsPerChunk: 12,
    windowCellsSide: 0,
    windowMeters: 2048,
    regionNode: "region",
    maxVisibleBuildings: 108,
    maxVisibleTrees: 256,
    maxVisibleProps: 128,
    maxVisibleRuins: 256,
    maxFragmentCubes: 256,
    voxelBuildings: false,
    forceScale: 27,
    viewDistance: 8192,
    fogNear: 1500,
    fogFar: 10240,
    orbitDist: 3200,
    pitchDeg: 55,
    fovDeg: 50,
    cameraFar: 20000,
    skyColor: 0x6288b4,
    fogColor: 0x87a2c0,
    groundColor: 0x63774f,
    roadColor: 0x6b6352,
    maxDrawCalls: 120,
    maxTriangles: 1_500_000,
    maxTextures: 80,
    maxGeometries: 120,
    hugeHeight: 1200,
    walkSpeed: 384,
    stride: 546,
    particleScale: 27,
    destructionModel: "v2",
  },
];

export function specOf(level: DemoLevel): LevelSpec {
  return LEVEL_SPECS[level - 3];
}

export const FAST_MOVE_MULTIPLIER = 10;

export function effectiveWalkSpeedOf(level: DemoLevel, fastMove: boolean): number {
  const base = specOf(level).walkSpeed;
  // branch-justification: SF-3 ③ fast-move toggle contract is exactly 10x base spec walkSpeed; single toggle literal
  return fastMove ? base * FAST_MOVE_MULTIPLIER : base;
}

/** 将任意数值 clamp 到合法 DemoLevel 3..4（非法/NaN → 3）。 */
export function clampLevel(n: number): DemoLevel {
  if (!Number.isFinite(n)) return 3;
  const v = Math.max(3, Math.min(4, Math.round(n)));
  return v as DemoLevel;
}

export function stepLevel(level: DemoLevel, dir: number): DemoLevel {
  return clampLevel(level + dir);
}

export interface LevelClickResult {
  level: DemoLevel;
  switched: boolean;
}

export function clickLevel(current: DemoLevel, transitioning: boolean, dir: number): LevelClickResult {
  if (transitioning) return { level: current, switched: false };
  const next = stepLevel(current, dir);
  return { level: next, switched: next !== current };
}

export interface LevelMeta {
  level: DemoLevel;
  name: string;
  worldSize: number;
  chunkSize: number;
  maxChunks: number;
  maxDrawCalls: number;
  maxTriangles: number;
  viewDistance: number;
  orbitDist: number;
  fogNear: number;
  fogFar: number;
  groundColor: number;
  roadColor: number;
  pitchDeg: number;
  fovDeg: number;
  maxBuildingsPerChunk: number;
  windowMeters: number;
  windowCellsSide: number;
  regionNode: RegionNode;
  maxVisibleBuildings: number;
  maxVisibleTrees: number;
  maxVisibleProps: number;
  maxVisibleRuins: number;
  maxFragmentCubes: number;
  voxelBuildings: boolean;
  forceScale: number;
  destructionModel: DestructionModel;
  hugeHeight: number;
  walkSpeed: number;
  stride: number;
  particleScale: number;
}

export function levelMetaOf(spec: LevelSpec): LevelMeta {
  return {
    level: spec.level,
    name: spec.name,
    worldSize: spec.worldSize,
    chunkSize: spec.chunkSize,
    maxChunks: spec.maxChunks,
    maxDrawCalls: spec.maxDrawCalls,
    maxTriangles: spec.maxTriangles,
    viewDistance: spec.viewDistance,
    orbitDist: spec.orbitDist,
    fogNear: spec.fogNear,
    fogFar: spec.fogFar,
    groundColor: spec.groundColor,
    roadColor: spec.roadColor,
    pitchDeg: spec.pitchDeg,
    fovDeg: spec.fovDeg,
    maxBuildingsPerChunk: spec.maxBuildingsPerChunk,
    windowMeters: spec.windowMeters,
    windowCellsSide: spec.windowCellsSide,
    regionNode: spec.regionNode,
    maxVisibleBuildings: spec.maxVisibleBuildings,
    maxVisibleTrees: spec.maxVisibleTrees,
    maxVisibleProps: spec.maxVisibleProps,
    maxVisibleRuins: spec.maxVisibleRuins,
    maxFragmentCubes: spec.maxFragmentCubes,
    voxelBuildings: spec.voxelBuildings,
    forceScale: spec.forceScale,
    destructionModel: spec.destructionModel,
    hugeHeight: spec.hugeHeight,
    walkSpeed: spec.walkSpeed,
    stride: spec.stride,
    particleScale: spec.particleScale,
  };
}

export interface HugeScaleRow {
  level: DemoLevel;
  h: number;
  orbitDist: number;
  walkSpeed: number;
  stride: number;
  particleScale: number;
}

/** 身高/相机/速度/步距表（单一来源：LEVEL_SPECS）。 */
export function hugeScaleTable(): HugeScaleRow[] {
  return LEVEL_SPECS.map((s) => ({
    level: s.level,
    h: s.hugeHeight,
    orbitDist: s.orbitDist,
    walkSpeed: s.walkSpeed,
    stride: s.stride,
    particleScale: s.particleScale,
  }));
}

export function hugeScaleOf(level: DemoLevel): HugeScaleRow {
  const s = specOf(level);
  return {
    level: s.level,
    h: s.hugeHeight,
    orbitDist: s.orbitDist,
    walkSpeed: s.walkSpeed,
    stride: s.stride,
    particleScale: s.particleScale,
  };
}

export interface ZoomState {
  level: DemoLevel;
  worldSize: number;
  chunkSize: number;
  orbitDist: number;
  fogNear: number;
  fogFar: number;
  hugeHeight: number;
}

export function zoomStateOf(level: DemoLevel): ZoomState {
  const s = specOf(level);
  return {
    level,
    worldSize: s.worldSize,
    chunkSize: s.chunkSize,
    orbitDist: s.orbitDist,
    fogNear: s.fogNear,
    fogFar: s.fogFar,
    hugeHeight: s.hugeHeight,
  };
}

/** 级别切换状态机（两段：request → stepTransition 完成）。 */
export interface LevelTransition {
  level: DemoLevel;
  transitioning: boolean;
  pending: DemoLevel | null;
}

export function idleTransition(level: DemoLevel = 3): LevelTransition {
  return { level, transitioning: false, pending: null };
}

export interface TransitionRequest {
  transition: LevelTransition;
  switched: boolean;
}

export function requestLevel(t: LevelTransition, target: number): TransitionRequest {
  if (t.transitioning) return { transition: t, switched: false };
  if (target !== 3 && target !== 4) return { transition: t, switched: false };
  const next = target as DemoLevel;
  if (next === t.level) return { transition: t, switched: false };
  return { transition: { level: t.level, transitioning: true, pending: next }, switched: true };
}

export function requestZoom(t: LevelTransition, dir: number): TransitionRequest {
  if (t.transitioning) return { transition: t, switched: false };
  const next = stepLevel(t.level, dir);
  if (next === t.level) return { transition: t, switched: false };
  return { transition: { level: t.level, transitioning: true, pending: next }, switched: true };
}

export function completeTransition(t: LevelTransition): LevelTransition {
  if (!t.transitioning || t.pending === null) return t;
  return { level: t.pending, transitioning: false, pending: null };
}

/** 切换失败回滚：保持旧级、解禁按钮（transitioning=false, pending=null）。 */
export function rollbackTransition(t: LevelTransition): LevelTransition {
  return { level: t.level, transitioning: false, pending: null };
}

export interface TransitionOutcome {
  transition: LevelTransition;
  applied: boolean;
  error: string | null;
}

/** stepTransition 的异步恢复纯逻辑：apply 抛错 → 回滚旧级 + 返回错误文本；caller 负责写入 errorText/syncUi。 */
export async function runLevelTransition(
  t: LevelTransition,
  apply: () => Promise<boolean>,
): Promise<TransitionOutcome> {
  try {
    const applied = await apply();
    if (!applied) return { transition: t, applied: false, error: null };
    return { transition: t, applied: true, error: null };
  } catch (e) {
    return {
      transition: rollbackTransition(t),
      applied: false,
      error: String((e as { message?: string })?.message ?? e),
    };
  }
}
