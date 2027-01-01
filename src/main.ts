import * as THREE from "three";
import { runGuardedAsyncLoad } from "./core/asyncLoadGuard";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  LEVEL_SPECS,
  specOf,
  levelMetaOf,
  zoomStateOf,
  hugeScaleOf,
  idleTransition,
  requestLevel,
  requestZoom,
  completeTransition,
  runLevelTransition,
  effectiveWalkSpeedOf,
  type DemoLevel,
  type LevelSpec,
  type LevelTransition,
} from "./core/levels";
import { DISTRICTS, LAYOUT_SEED, type District } from "./core/layout";
import {
  buildHit,
  hitRadius,
  hitVertical,
  stepEventsOf,
  resetWalkPhaseOnRestart,
  normalizeDirection,
  normalizeAdvanceSeconds,
  normalizeWalkSteps,
  DEFAULT_WALK_POWER,
  type StepState,
} from "./core/footstep";
import { roll, type ParticleRoll } from "./core/particleRandom";
import { K7Layer } from "./render/k7Layer";
import { ledgerWriteBreakdown } from "./render/k7TileHost";
import { AggregateLayer } from "./render/aggregateLayer";
import { RubbleLayer } from "./render/rubbleLayer";
import { LodEngine } from "./render/lodEngine";
import { FRUSTUM_PLANE_DATA_LENGTH, packFrustumPlaneDataInto } from "./core/frustumCull";
import {
  L3_LOD_BANDS,
  L3_LOD_OFF,
  L3_LOD_OVERHEAD_BUDGET,
  L3_LOD_SELECT_TRI_BUDGET,
  L3_LOD_TOTAL_TRI_BUDGET,
  createWorldDataLodSource,
  l3RayGroundFocus,
  lodExtIdOf,
} from "./core/lodPlan";
import { K7_HOST_TIER_COUNT, type K7LodView } from "./render/k7Build";
import { RegionLayer } from "./render/regionLayer";
import {
  createLedger,
  clearAll,
  applyDamageEvent,
  compactLedgerEvents,
  applyDirectHit,
  resolveEntityState,
  type DestroyLedger,
  type DamageEventInput,
} from "./core/destroyLedger";
import { destructionMetaOf, type V2Hit } from "./core/v2Destruction";
import { buildingGridSpecAt } from "./core/gridCity";
import { getWorldData, parseEntityKey, stats as worldDataStats } from "./core/worldData";
import { styleForWorld } from "./core/style";
import { worldColOfX, worldRowOfZ } from "./core/worldCoords";
import { buildParamsUrl, initialFocusFor, parseSeed, parseStyle } from "./core/urlParams";
import { paramsSnapshot, type ParamSnapshot } from "./gen/params";
import { updateParamsHud } from "./gen/hudParams";
import { IMPL_VERSION } from "./core/genBlock";
import {
  fullRegionMap,
  generateRegionMap,
  regionAt,
  regionCountSummary,
} from "./core/regionGenLayer";
import { activeChunkRefs, chunkWorldRect, planProcDecor, worldToChunk } from "./core/k7Impact";
import { HugeView } from "./render/hugeView";
import { ParticleLayer, type SpawnRecord } from "./render/particleLayer";
import { loadCharacter, type MmdModelId } from "./mmd/mmdAsset";
import {
  advanceSubsteps,
  beginCharge,
  beginPlayerAction,
  beginStomp,
  beginWalk,
  beginWalkHold,
  computeAim,
  createPlayerState,
  createSkillState,
  isActionBusy,
  isSettled,
  playerBlur,
  playerKeyDown,
  playerKeyUp,
  playerPointerLook,
  playerPress,
  playerRelease,
  playerSpecial,
  playerToggleStep,
  playerWheelClose,
  playerWheelMove,
  playerWheelRelease,
  releaseCharge,
  requestStance,
  setExpression as setExpressionState,
  tickPlayer,
  walkStop,
  type HitEvent,
  type PlayerState,
  type SkillState,
} from "./ik";
import {
  createFollowCameraState,
  notifyHitCamera,
  resetFollowCamera,
  updateFollowCamera,
  type FollowCameraState,
} from "./ik-glue/camera";
import {
  createAimHud,
  disposeAimHud,
  updateAimHud,
  type AimHud,
} from "./ik-glue/aim-hud";
import {
  createTouchPad,
  isTouchDevice,
  type TouchPadHandle,
} from "./ik-glue/touch-pad";
import { loadMods, type ModSource } from "./particle/mods/loader";
import type { EffectDef } from "./particle/core/schema";
import { compileEffect } from "./particle/core/kinds";
import { Ui } from "./ui/hud";
import {
  FpsWindow,
  StatsOverlay,
  combineRendererStats,
  createEmptyFrameStats,
  type FrameStats,
} from "./ui/statsOverlay";

const query = new URLSearchParams(window.location.search);
const shotMode = query.get("shot") === "1";
const lowfx = query.get("lowfx") === "1";
const rawStyle = parseStyle(query.get("style"));
const bootSeed = parseSeed(query.get("seed")) ?? LAYOUT_SEED;
const bootFocus = initialFocusFor(bootSeed, rawStyle);

// 单上下文 r159：demo 自建唯一 Scene / PerspectiveCamera / WebGLRenderer(#view)，无 vendor 渲染器 / 无第二上下文。
const scene = new THREE.Scene();
scene.name = "demo";
const renderer = new THREE.WebGLRenderer({
  canvas: document.getElementById("view") as HTMLCanvasElement,
  antialias: !lowfx,
  powerPreference: "high-performance",
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = false;
const CAMERA_NEAR = 0.5;
const camera = new THREE.PerspectiveCamera(
  50,
  window.innerWidth / Math.max(1, window.innerHeight),
  CAMERA_NEAR,
  3000,
);
let orbit: OrbitControls | null = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = false;
orbit.enableZoom = true;
orbit.enablePan = false;
orbit.rotateSpeed = 0.8;
orbit.minDistance = CAMERA_NEAR * 2;
orbit.maxDistance = Number.POSITIVE_INFINITY;
orbit.maxPolarAngle = Math.PI;
orbit.mouseButtons = {
  LEFT: THREE.MOUSE.ROTATE,
  MIDDLE: THREE.MOUSE.DOLLY,
  RIGHT: THREE.MOUSE.ROTATE,
};

const renderRatio = lowfx ? 0.5 : Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(renderRatio);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.info.autoReset = false;
const statsOverlay = new StatsOverlay();
const fpsWindow = new FpsWindow();
let lastStats: FrameStats = createEmptyFrameStats();

const GROUND_PLANE_MARGIN = 2048;
const GROUND_PLANE_SIZE = 98304 + GROUND_PLANE_MARGIN * 2;
const GROUND_PLANE_Y = 0;
const GROUND_PLANE_ROTATION_X = -Math.PI / 2;
const GROUND_COLOR = 0x63774f;
const groundGeometry = new THREE.PlaneGeometry(GROUND_PLANE_SIZE, GROUND_PLANE_SIZE);
const groundMaterial = new THREE.MeshLambertMaterial({
  color: GROUND_COLOR,
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
});
const ground = new THREE.Mesh(groundGeometry, groundMaterial);
ground.name = "flat-ground";
ground.rotation.x = GROUND_PLANE_ROTATION_X;
ground.position.y = GROUND_PLANE_Y;
scene.add(ground);

const hemiLight = new THREE.HemisphereLight(0xffffff, 0x6f7a70, 1.4);
scene.add(hemiLight);
const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
scene.add(ambientLight);
const dirLight = new THREE.DirectionalLight(0xffffff, 2.0);
dirLight.position.set(300, 600, 200);
dirLight.castShadow = false;
scene.add(dirLight);

interface HitRecord {
  kind: string;
  power: number;
  h: number;
  x: number;
  z: number;
  d: number;
  vertical: number;
  yaw: number;
  foot: number;
  shoeShape: unknown;
  stampShoeShape: unknown;
  stampCalled: boolean;
  source?: string;
  special?: number;
}

interface WalkSession {
  dirX: number;
  dirZ: number;
  steps: number;
  walked: number;
  released: boolean;
  remainingSeconds: number | null;
}

interface HudSnapshot {
  ready: boolean;
  error: string | null;
  level: DemoLevel;
  levelName: string;
  transitioning: boolean;
  style: District;
  retailDerived: boolean;
  signParts: number;
  signColorHex: string;
  implVersion: string;
  k7Blocks: number;
  k7BuildingBlocks: number;
  k7AliveBlocks: number;
  k7NonBuildingBlocks: number;
  k7Destroying: number;
  k7Destroyed: number;
  destroyedCells: number;
  buildingsVisible: number;
  destroyed: number;
  debris: number;
  pending: number;
  particlesAlive: number;
  particleInstances: number;
  activeRenderers: string[];
  lastPreset: string | null;
  lastParticleSeed: number | null;
  hugeHeight: number;
  hugeX: number;
  hugeZ: number;
  hugeYaw: number;
  mmdAnim: string;
  cameraDist: number;
  fps: number;
  hitCount: number;
  lastHit: HitRecord | null;
  frames: number;
  partsTotal: number;
  stats: FrameStats;
  drawCalls: number;
  walkSpeed: number;
  fastMove: boolean;
  lastTransitionTotalMs: number | null;
}

interface ZoomResult {
  switched: boolean;
  level: DemoLevel;
}

interface StyleResult {
  district: District;
  switched: boolean;
  rebuiltBlocks: number;
  destroyedCleared: boolean;
}

interface FootstepParticleOpts {
  x?: number;
  z?: number;
  yaw?: number;
}

interface DemoApi {
  readonly ready: boolean;
  readonly error: string | null;
  hud(): HudSnapshot | null;
  params(): ParamSnapshot | null;
  meta(): Record<string, unknown> | null;
  zoomIn(): ZoomResult | null;
  zoomOut(): ZoomResult | null;
  setLevel(level: number): ZoomResult | null;
  zoomState(): Record<string, unknown> | null;
  /** 只读：当前相机轨道状态（yaw/pitch/distance/target/ikMode）——供 perf inputTrace 采样（不改任何状态） */
  cameraInfo(): { yaw: number; pitch: number; distance: number; target: { x: number; y: number; z: number } | null; ikMode: boolean } | null;
  stepTransition(opts?: { advanceSeconds?: number }): Promise<HudSnapshot | null>;
  setStyle(district: string): StyleResult | null;
  cycleStyle(): StyleResult | null;
  visibleBuildingCount(): number | null;
  perfInfo(): Record<string, unknown> | null;
  damageEvent(input: DamageEventInput): Record<string, unknown> | null;
  damageEntity(key: string, forceSize: number, opts?: { damageType?: string }): Record<string, unknown> | null;
  entityState(key: string): Record<string, unknown> | null;
  blockInfo(key: string): Record<string, unknown> | null;
  lodInfoOf(key: string): Record<string, unknown> | null;
  ledgerInfo(): Record<string, unknown> | null;
  regionInfo(): Record<string, unknown> | null;
  showRegionOverview(show: boolean): Record<string, unknown> | null;
  setInput(input: { x: number; z: number }): { x: number; z: number } | null;
  releaseInput(): boolean | null;
  walk(opts?: { direction?: { x: number; z: number }; steps?: number; seconds?: number; expression?: string }): Record<string, unknown> | null;
  idle(): boolean | null;
  advance(seconds: number): HudSnapshot | null;
  step(seconds?: number): HudSnapshot | null;
  hitLog(): HitRecord[] | null;
  damageInfo(): Record<string, number> | null;
  shoeInfo(): Record<string, unknown> | null;
  particleInfo(): Record<string, unknown> | null;
  triggerFootstepParticle(opts?: FootstepParticleOpts): SpawnRecord | null;
  clearParticles(): Record<string, unknown> | null;
  setRubbleLimit(limit: number, intensity?: number): boolean | null;
  /** 直接对世界坐标施加 impact（不移动焦点；R1 远块 ensureImpactActive 兜底观测动作） */
  impactAt(
    x: number,
    z: number,
    opts?: { d?: number; vertical?: number; height?: number; power?: number },
  ): Record<string, number> | null;
  mmdInfo(): Record<string, unknown> | null;
  ikState(): Record<string, unknown> | null;
  setIkMode(on: boolean): Record<string, unknown> | null;
  special(index: number): Record<string, unknown> | null;
  setStance(target: "crawl" | "stand"): boolean;
  setExpression(name: string, weight?: number, fadeMs?: number): boolean;
  toggleStep(): Record<string, unknown> | null;
  aimInfo(): Record<string, unknown> | null;
  touchInfo(): Record<string, unknown> | null;
  walkHold(opts?: { direction?: { x: number; z: number }; expression?: string }): Record<string, unknown> | null;
  walkStop(): Record<string, unknown> | null;
  skill(
    name: string,
    opts?: { x?: number; z?: number; foot?: number | "next" },
  ): Record<string, unknown> | null;
  releaseSkill(): Record<string, unknown> | null;
  focus(x: number, z: number, frameBudget?: boolean): HudSnapshot | null;
  setCamera(opts: {
    yaw?: number;
    pitch?: number;
    distance?: number;
    target?: { x: number; y: number; z: number };
  }): Record<string, number> | null;
  hugeDebug(): Record<string, unknown> | null;
  setHugeVisible(visible: boolean): boolean | null;
  setRenderScale(ratio: number): boolean | null;
  projectPoint(x: number, y: number, z: number): Record<string, unknown> | null;
  reset(): HudSnapshot | null;
  dispose(): { disposed: boolean; listenersRemoved: number } | null;
}

let ready = false;
let errorText: string | null = null;
let disposed = false;
let transitionToken = 0;
let transitionLoads = 0;
let pendingStepTransition: Promise<HudSnapshot | null> | null = null;
let pendingPartialAdvanceSeconds: number | null = null;
let transition: LevelTransition = idleTransition(3);
const WORLD_SIZE_REF = 98304;
function currentStyle(): District {
  return styleForWorld(bootSeed, huge?.x ?? bootFocus.x, huge?.z ?? bootFocus.z);
}
let k7Layer: K7Layer | null = null;
let aggregateLayer: AggregateLayer | null = null;
let rubbleLayer: RubbleLayer | null = null;
const lodEngine = new LodEngine(createWorldDataLodSource(getWorldData(bootSeed)));
const lodFrustum = new THREE.Frustum();
const lodProjScreen = new THREE.Matrix4();
const lodPlaneData = new Float32Array(FRUSTUM_PLANE_DATA_LENGTH);
let lastLodCamElements: Float32Array | null = null;
let lodMotionStartCamElements: Float32Array | null = null;
const lodView: K7LodView = {
  tierOf: (id: number) => lodEngine.getIndex().tierOfExt(id),
  visibleOf: (id: number) => lodEngine.getIndex().isVisibleExt(id),
};
let regionLayer: RegionLayer | null = null;
interface VoxelBuildingLayer {
  attachVoxelLayer(regionLayer: RegionLayer, specAt: typeof buildingGridSpecAt): void;
}
const voxelLayer: VoxelBuildingLayer | null = null;
const l3Timings = {
  k7TickMs: 0,
  simMs: 0,
  renderMs: 0,
  renderCallMs: 0,
  hudMs: 0,
};
const destroyLedger: DestroyLedger = createLedger();
let huge: HugeView | null = null;
let ikMode = false;
let ikState: SkillState = createSkillState();
let ikPlayer: PlayerState = createPlayerState({ yaw: -Math.PI });
let followCamera: FollowCameraState = createFollowCameraState();
let aimHud: AimHud | null = null;
let touchPad: TouchPadHandle | null = null;
let lastIkMouse: { x: number; y: number } | null = null;
let particleLayer: ParticleLayer | null = null;
let ui: Ui | null = null;
const effectDefs = new Map<string, EffectDef>();
let loadErrors: string[] = [];

const hitLog: HitRecord[] = [];
const MAX_HIT_LOG = 500;
let impactCount = 0;
let drawFrames = 0;
let particleStep = 0;
const presetsSeen = new Set<string>();
let lastPreset: string | null = null;
let lastParticleSeed: number | null = null;
let lastSpawn: SpawnRecord | null = null;
let walkPhase = 0;
let stepState: StepState = { stepIndex: 0, prevPhase: 0 };
let inputOverride: { x: number; z: number } | null = null;
let walkSession: WalkSession | null = null;
let cameraYaw = 0;
let cameraPitch = 55;
let cameraDist = 400;
let cameraOverride: {
  yaw: number;
  pitch: number;
  distance: number;
  target: { x: number; y: number; z: number } | null;
} | null = null;
let bootMs = 0;
let layerBuildMs = 0;
let renderedFrames = 0;
let lastSimMs = 0;
let lastRenderMs = 0;
// SF-L1C #1/#2 诊断：切级/装饰/glb follow 分段耗时
let lastApplyLevelMs = 0;
let lastFinishRenderMs = 0;
let lastFinishSwapMs = 0;
let lastApplySpecMs = 0;
let fps = 60;
let rafId = 0;
let resizeHandler: (() => void) | null = null;
let pagehideHandler: (() => void) | null = null;
let ikInputCleanup: (() => void) | null = null;

const TRANSITION_DURATION = 0.6;
const TRANSITION_STEP_MAX = 0.02;
const WATCHDOG_POLL_MS = 400;
const FRAME_STALL_MS = 800;

interface TransitionAnim {
  toLevel: DemoLevel;
  fromH: number;
  toH: number;
  fromDist: number;
  toDist: number;
  fromPitch: number;
  toPitch: number;
  fromFov: number;
  toFov: number;
  fromYaw: number;
  toYaw: number;
  currentH: number;
  currentDist: number;
  currentPitch: number;
  currentFov: number;
  currentYaw: number;
  elapsed: number;
  duration: number;
  startedAtMs: number | null;
  targetFrameSeen: boolean;
  clockMode: "wall" | "manual";
}

let transitionAnim: TransitionAnim | null = null;
let transitionTimer: number | null = null;
let transitionWatchdog: number | null = null;
let pendingLayer: { next: DemoLevel; token: number; k7: K7Layer | null; region: RegionLayer | null } | null = null;
let transitionDoneResolve: (() => void) | null = null;
let lastTransitionTotalMs: number | null = null;
let lastFrameTickAt = performance.now();
let fastMove = false;

function clearTransitionTimers(): void {
  if (transitionTimer !== null) {
    clearTimeout(transitionTimer);
    transitionTimer = null;
  }
  if (transitionWatchdog !== null) {
    clearTimeout(transitionWatchdog);
    transitionWatchdog = null;
  }
}

function disposePendingLayer(): void {
  if (!pendingLayer) return;
  pendingLayer.k7?.dispose();
  pendingLayer.region?.dispose();
  pendingLayer = null;
}

function armTransitionWatchdog(resolve: () => void): void {
  if (transitionWatchdog !== null) {
    clearTimeout(transitionWatchdog);
    transitionWatchdog = null;
  }
  transitionWatchdog = window.setTimeout(() => {
    transitionWatchdog = null;
    if (!transition.transitioning) {
      resolve();
      return;
    }
    // branch-justification: 兜底仅在 rAF 停摆 >800ms（页面隐藏/节流）时强制推进；正常帧循环由 frame 确认终态帧后再翻转
    if (performance.now() - lastFrameTickAt <= FRAME_STALL_MS) {
      armTransitionWatchdog(resolve);
      return;
    }
    if (transitionAnim) {
      advanceTransitionClock(Math.max(0, transitionAnim.duration - transitionAnim.elapsed));
      transitionAnim.targetFrameSeen = true;
    }
    if (maybeFinishTransition()) renderNow();
    if (!transition.transitioning) resolve();
    else armTransitionWatchdog(resolve);
  }, WATCHDOG_POLL_MS);
}

function mutatorBlocked(): boolean {
  return !ready || disposed || transition.transitioning;
}

function currentLevel(): DemoLevel {
  return transition.level;
}

const l3FocusDir = new THREE.Vector3();

function l3WindowCenter(): { focusX: number; focusZ: number } {
  const target = cameraOverride?.target ?? (orbit ? orbit.target : null);
  // branch-justification: ①IK 模式相机跟随玩家但 orbit.target 不更新，需走前向地面交点；②非 IK 且无观察目标时缺省回退前向交点
  if (!ikMode && target) {
    return { focusX: target.x, focusZ: target.z };
  }
  camera.getWorldDirection(l3FocusDir);
  return l3RayGroundFocus(
    camera.position.x,
    camera.position.y,
    camera.position.z,
    l3FocusDir.x,
    l3FocusDir.y,
    l3FocusDir.z,
  );
}

/** LOD 焦点（观察目标 / 相机前向地面交点）+ 视锥可见优先；移动>4m 才重算；tier0|1 host + tier2/3 层由结果驱动 */
function refreshL3Lod(force = false): void {
  if (transition.transitioning || transition.level !== 3 || !k7Layer) return;
  camera.updateMatrixWorld();
  const camEls = camera.matrixWorld.elements;
  let cameraStatic = false;
  if (lastLodCamElements) {
    cameraStatic = true;
    for (let i = 0; i < 16; i += 1) {
      if (Math.abs(camEls[i] - lastLodCamElements[i]) > 1e-4) {
        cameraStatic = false;
        break;
      }
    }
  }
  let cameraReturned = false;
  if (cameraStatic) {
    lodMotionStartCamElements = Float32Array.from(camEls);
  } else if (lodMotionStartCamElements) {
    cameraReturned = true;
    for (let i = 0; i < 16; i += 1) {
      if (Math.abs(camEls[i] - lodMotionStartCamElements[i]) > 1e-4) {
        cameraReturned = false;
        break;
      }
    }
  } else {
    lodMotionStartCamElements = Float32Array.from(camEls);
  }
  lastLodCamElements = Float32Array.from(camEls);
  const center = l3WindowCenter();
  lodProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  lodFrustum.setFromProjectionMatrix(lodProjScreen);
  packFrustumPlaneDataInto(lodFrustum, lodPlaneData);
  lodEngine.update(center.focusX, center.focusZ, lodPlaneData, destroyLedger.revision, {
    x: camera.position.x,
    y: camera.position.y,
    z: camera.position.z,
  });
  lodEngine.applyFrustum(lodPlaneData);
  const result = lodEngine.getResult();
  k7Layer.applyLod(lodEngine.getSelection(), result, lodView, force, cameraStatic, cameraReturned);
  const index = lodEngine.getIndex();
  if (aggregateLayer) aggregateLayer.applyLod(result, index, destroyLedger.revision, destroyLedger, bootSeed);
  if (rubbleLayer) {
    rubbleLayer.sync({
      ledger: destroyLedger,
      seed: bootSeed,
      focusX: center.focusX,
      focusZ: center.focusZ,
      cameraX: camera.position.x,
      cameraZ: camera.position.z,
      cameraDist,
      force,
    });
  }
}

function lodVisibleTotal(): number {
  const res = lodEngine.getResult();
  let n = 0;
  for (let t = 0; t < L3_LOD_BANDS.length; t += 1) n += res.visibleByTier[t];
  return n;
}

function visibleCountInternal(): number {
  if (currentLevel() <= 3) return lodVisibleTotal();
  return 0;
}

function paramsView() {
  const focusX = huge?.x ?? bootFocus.x;
  const focusZ = huge?.z ?? bootFocus.z;
  return {
    getStyle: () => currentStyle(),
    getSeed: () => bootSeed,
    getPrimarySpec: () => buildingGridSpecAt(bootSeed, worldColOfX(focusX), worldRowOfZ(focusZ)),
    getBlockCount: () => visibleCountInternal(),
  };
}

function clearL3LodState(): void {
  lodEngine.reset();
  lastLodCamElements = null;
  lodMotionStartCamElements = null;
  aggregateLayer?.clear();
  rubbleLayer?.clear();
}

function detachL3Layers(): void {
  clearL3LodState();
}

function attachL3Layers(rebuild: boolean): void {
  if (!k7Layer) {
    detachL3Layers();
    return;
  }
  if (rebuild) clearL3LodState();
  refreshL3Lod(true);
}

function lodMetaOf(): Record<string, unknown> {
  const sel = lodEngine.getSelection();
  const res = lodEngine.getResult();
  const idx = lodEngine.getIndex();
  const k7lod = k7Layer?.lodStats() ?? {
    hostRepacks: 0,
    hostUploads: 0,
    hostUploadSlots: 0,
    hostUploadRanges: 0,
    syncLedgerCalls: 0,
    syncLedgerDirtyAllHits: 0,
    reconcileCalls: 0,
    retireCalls: 0,
    retireFallbackRepacks: 0,
    retireInPlaceVisits: 0,
    recomputeSignStatsCalls: 0,
    refreshMeshesCalls: 0,
    exitBlockRefreshCalls: 0,
    hostsPendingDirty: 0,
    packItemVisits: 0,
    hiddenRedirectVisits: 0,
    lowDropped: 0,
    lowLeaks: 0,
    blockBuilds: 0,
    blockCacheHits: 0,
    removeItemVisits: 0,
    compactPartsVisits: 0,
    batchPackCalls: 0,
    dirtyBatchPacks: 0,
    skippedBatches: 0,
    deferredBatchPacks: 0,
    batchesTotal: 0,
    dirtyBlocks: 0,
    liveBatchMeshes: 0,
    hostLiveBatches: 0,
    packedByTier: new Array<number>(K7_HOST_TIER_COUNT).fill(0),
    trisByTier: new Array<number>(K7_HOST_TIER_COUNT).fill(0),
    visibleBlocksByTier: new Array<number>(K7_HOST_TIER_COUNT).fill(0),
  };
  const agg = aggregateLayer?.stats() ?? {
    selected: 0,
    visible: 0,
    rendered: 0,
    collapsed: 0,
    skippedCollapsed: 0,
    uploads: 0,
    triangles: 0,
    meshes: 0,
    capacity: 0,
  };
  const ruin = rubbleLayer?.stats() ?? {
    visibleRuins: 0,
    chunkInstances: 0,
    chunkBudget: 0,
    moundTris: 0,
    uploads: 0,
    meshes: 0,
    triangles: 0,
    near: 0,
    mid: 0,
    far: 0,
    byDetail: [0, 0, 0, 0, 0, 0, 0, 0],
    mounds: 0,
    piecesByKind: {},
    dropped: 0,
    droppedByKind: {},
    siteMapBound: false,
    capacity: 0,
    moundTrisBudget: 0,
    truncatedRuins: 0,
    moundRebuilds: 0,
    moundMergedRebuilds: 0,
    ruinSlotsRewritten: 0,
  };
  const selectedByTier = new Array<number>(L3_LOD_BANDS.length).fill(0);
  const visibleByTier = new Array<number>(L3_LOD_BANDS.length).fill(0);
  for (let t = 0; t < L3_LOD_BANDS.length; t += 1) {
    selectedByTier[t] = sel.selectedByTier[t] ?? 0;
    visibleByTier[t] = res.visibleByTier[t] ?? 0;
  }
  const renderedByTier = new Array<number>(L3_LOD_BANDS.length).fill(0);
  const visibleRenderedByTier = new Array<number>(L3_LOD_BANDS.length).fill(0);
  const byTierTri = new Array<number>(L3_LOD_BANDS.length).fill(0);
  for (let t = 0; t < k7lod.packedByTier.length && t < L3_LOD_BANDS.length; t += 1) {
    renderedByTier[t] = k7lod.packedByTier[t] ?? 0;
    visibleRenderedByTier[t] = k7lod.visibleBlocksByTier[t] ?? 0;
    byTierTri[t] = k7lod.trisByTier[t] ?? 0;
  }
  if (L3_LOD_BANDS.length > 0) {
    renderedByTier[L3_LOD_BANDS.length - 1] = agg.rendered;
    visibleRenderedByTier[L3_LOD_BANDS.length - 1] = agg.rendered;
    byTierTri[L3_LOD_BANDS.length - 1] = agg.triangles;
  }
  let selectedTotal = 0;
  let visibleTotal = 0;
  let renderedTotal = 0;
  let visibleRenderedTotal = 0;
  let sumTri = 0;
  for (let t = 0; t < L3_LOD_BANDS.length; t += 1) {
    selectedTotal += selectedByTier[t];
    visibleTotal += visibleByTier[t];
    renderedTotal += renderedByTier[t];
    visibleRenderedTotal += visibleRenderedByTier[t];
    sumTri += byTierTri[t];
  }
  const statsTriangles = lastStats.triangles;
  const overhead = statsTriangles - sumTri;
  return {
    bands: L3_LOD_BANDS.map((band) => ({ ...band })),
    counts: { selected: selectedByTier, rendered: renderedByTier, visible: visibleByTier },
    selected: { total: selectedTotal, byTier: selectedByTier },
    visible: { total: visibleTotal, byTier: visibleByTier },
    rendered: { total: renderedTotal, byTier: renderedByTier },
    visibleRendered: { total: visibleRenderedTotal, byTier: visibleRenderedByTier },
    culled: selectedTotal - visibleTotal,
    triangles: {
      byTier: byTierTri,
      total: sumTri,
      overhead,
      stats: statsTriangles,
      budget: L3_LOD_TOTAL_TRI_BUDGET,
      selectBudget: L3_LOD_SELECT_TRI_BUDGET,
      overheadBudget: L3_LOD_OVERHEAD_BUDGET,
    },
    candidates: idx.count,
    selectionVersion: sel.selectionVersion,
    visibilityVersion: res.visibilityVersion,
    ledgerRevision: destroyLedger.revision,
    layers: {
      k7LiveBatchMeshes: k7lod.liveBatchMeshes,
      activeHosts: k7Layer ? k7Layer.activeHostCount : 0,
      hostLiveBatches: k7lod.hostLiveBatches,
      aggregate: { ...agg },
      ruin: { ...ruin },
    },
    diag: {
      ...lodEngine.diag,
      hostRepacks: k7lod.hostRepacks,
      hostUploads: k7lod.hostUploads,
      hostUploadSlots: k7lod.hostUploadSlots,
      hostUploadRanges: k7lod.hostUploadRanges,
      uploadSlots: k7lod.hostUploadSlots,
      syncLedgerCalls: k7lod.syncLedgerCalls,
      syncLedgerDirtyAllHits: k7lod.syncLedgerDirtyAllHits,
      reconcileCalls: k7lod.reconcileCalls,
      retireCalls: k7lod.retireCalls,
      retireFallbackRepacks: k7lod.retireFallbackRepacks,
      retireInPlaceVisits: k7lod.retireInPlaceVisits,
      recomputeSignStatsCalls: k7lod.recomputeSignStatsCalls,
      refreshMeshesCalls: k7lod.refreshMeshesCalls,
      exitBlockRefreshCalls: k7lod.exitBlockRefreshCalls,
      hostsPendingDirty: k7lod.hostsPendingDirty,
      packItemVisits: k7lod.packItemVisits,
      hiddenRedirectVisits: k7lod.hiddenRedirectVisits,
      lowDropped: k7lod.lowDropped,
      lowLeaks: k7lod.lowLeaks,
      blockBuilds: k7lod.blockBuilds,
      blockCacheHits: k7lod.blockCacheHits,
      removeItemVisits: k7lod.removeItemVisits,
      compactPartsVisits: k7lod.compactPartsVisits,
      batchPackCalls: k7lod.batchPackCalls,
      dirtyBatchPacks: k7lod.dirtyBatchPacks,
      skippedBatches: k7lod.skippedBatches,
      deferredBatchPacks: k7lod.deferredBatchPacks,
      batchesTotal: k7lod.batchesTotal,
      totalVisits: k7lod.packItemVisits,
      dirtyBlocks: k7lod.dirtyBlocks,
      aggregateUploads: agg.uploads,
      ruinUploads: ruin.uploads,
      ruinVisible: ruin.visibleRuins,
      ruinChunkInstances: ruin.chunkInstances,
      moundRebuilds: ruin.moundRebuilds,
      moundMergedRebuilds: ruin.moundMergedRebuilds,
      ruinSlotsRewritten: ruin.ruinSlotsRewritten,
    },
  };
}

function applySpec(level: DemoLevel): void {
  const specT0 = performance.now();
  const spec = specOf(level);
  scene.background = new THREE.Color(spec.skyColor);
  scene.fog = new THREE.Fog(spec.fogColor, spec.fogNear, spec.fogFar);
  camera.fov = spec.fovDeg;
  camera.near = CAMERA_NEAR;
  camera.far = spec.cameraFar;
  camera.updateProjectionMatrix();
  huge?.setHeight(spec.hugeHeight);
  resetOrbitFraming(level);
  groundMaterial.color.setHex(spec.groundColor);
  lastApplySpecMs = Math.round((performance.now() - specT0) * 100) / 100;
}

const HUGE_FOOT_TARGET_Y = 0;
const CAMERA_GROUND_CLEARANCE = 0.5;

// branch-justification: L3(200)=1.0 / L4(1200)=6.0 由 2*near 与 0.5% 身高推导，不写死档位
function orbitMinDistanceOf(spec: LevelSpec): number {
  return Math.max(CAMERA_NEAR * 2, spec.hugeHeight * 0.005);
}

function resetOrbitFraming(level: DemoLevel): void {
  const controls = orbit;
  if (!controls) return;
  const spec = specOf(level);
  controls.minDistance = orbitMinDistanceOf(spec);
  controls.maxDistance = Number.POSITIVE_INFINITY;
  controls.maxPolarAngle = Math.PI;
  cameraOverride = null;
  cameraPitch = spec.pitchDeg;
  cameraDist = spec.orbitDist;
  cameraYaw = huge?.yaw ?? 0;
  const tx = huge?.x ?? 0;
  const ty = HUGE_FOOT_TARGET_Y;
  const tz = huge?.z ?? 0;
  controls.target.set(tx, ty, tz);
  const pitch = (cameraPitch * Math.PI) / 180;
  camera.position.set(
    tx + cameraDist * Math.cos(pitch) * Math.sin(cameraYaw),
    ty + cameraDist * Math.sin(pitch),
    tz + cameraDist * Math.cos(pitch) * Math.cos(cameraYaw),
  );
  camera.lookAt(controls.target);
  controls.update();
  cameraYaw = controls.getAzimuthalAngle();
  cameraPitch = 90 - (controls.getPolarAngle() * 180) / Math.PI;
  cameraDist = Math.round(camera.position.distanceTo(controls.target) * 100) / 100;
}

function effectiveWalkSpeed(level: DemoLevel): number {
  return effectiveWalkSpeedOf(level, fastMove);
}

function ikWorldBoundary(level: DemoLevel): number {
  const spec = specOf(level);
  return Math.max(0, spec.worldSize / 2 - Math.max(20, spec.hugeHeight * 0.086));
}

function ikWalkSpeedFactor(level: DemoLevel): number {
  const spec = specOf(level);
  return effectiveWalkSpeed(level) / spec.hugeHeight;
}

function createIkStateForLevel(
  level: DemoLevel,
  pos?: { x: number; z: number },
  stateYaw = -Math.PI,
): SkillState {
  const spec = specOf(level);
  const p = pos ? new THREE.Vector3(pos.x, 0, pos.z) : new THREE.Vector3(0, 0, 0);
  return createSkillState({
    h: spec.hugeHeight,
    p,
    yaw: stateYaw,
    worldBoundary: ikWorldBoundary(level),
    walkSpeedFactor: ikWalkSpeedFactor(level),
  });
}

function rebuildIkState(level: DemoLevel, pos?: { x: number; z: number }, stateYaw?: number): void {
  ikState = createIkStateForLevel(level, pos, stateYaw);
  resetFollowCamera(followCamera, ikState.p);
  if (huge) {
    huge.resetPlantYaw(ikState.yaw);
    huge.poseState(ikState, 1 / 60);
  }
  if (ikMode) updateFollowCamera(camera, ikState, ikPlayer, followCamera, 0);
}

function aimSnapshot(): Record<string, unknown> | null {
  const a = computeAim(ikState, ikPlayer);
  if (!a) return null;
  return {
    visible: a.visible,
    pos: [a.pos.x, a.pos.y, a.pos.z],
    yaw: a.yaw,
    h: a.h,
    radius: a.radius,
    danger: a.danger,
    foot: a.foot,
    power: a.power,
    both: a.both ? a.both.map((v) => [v.x, v.y, v.z]) : null,
    soleVisible: a.soleVisible,
  };
}

function modelFromQuery(): MmdModelId {
  // branch-justification: ?model=xiaye1 selects an optional user-supplied PMX; default is the bundled Baixi model
  return new URLSearchParams(location.search).get("model") === "xiaye1" ? "xiaye1" : "baixi";
}

function springMetaOf(): Record<string, unknown> {
  if (!huge) {
    return {
      enabled: false,
      reason: "not-loaded",
      matchedCount: 0,
      jointCount: 0,
      missingCount: 0,
      springMissingBones: [],
      ticks: 0,
      tickMs: 0,
      writeBacks: 0,
      totalWrites: 0,
      maxAngle: 0,
    };
  }
  return huge.springMeta();
}

function ikStateSnapshot(): Record<string, unknown> {
  const st = ikState;
  const action = st.action;
  const pose = huge?.lastPose ?? null;
  return {
    mode: ikMode ? "ik" : "map",
    driver: "ik",
    h: st.h,
    worldBoundary: st.worldBoundary,
    walkSpeedFactor: st.walkSpeedFactor,
    p: [st.p.x, st.p.y, st.p.z],
    yaw: st.yaw,
    last: st.last,
    next: st.next,
    feet: st.feet.map((f) => [f.x, f.y, f.z]),
    action: action
      ? {
          type: action.type,
          i: action.i,
          t: action.t,
          power: action.power,
          held: action.held,
          heldTime: action.heldTime,
          landed: action.landed,
          land: action.land,
          tail: action.tail,
          releaseAt: action.releaseAt,
          releaseTime: action.releaseTime,
          special: action.special ?? null,
          repeat: (action as { repeat?: number }).repeat ?? 0,
          goal: [action.goal.x, action.goal.y, action.goal.z],
        }
      : null,
    session: st.session ? { ...st.session } : null,
    gait: st.gait ? { ...st.gait } : null,
    walkCount: st.walkCount,
    hits: st.hits.slice(-20).map((h) => ({ ...h })),
    time: st.time,
    stance: { ...st.stance },
    stanceId: st.stance.id,
    stancePhase: st.stance.phase,
    stanceT: st.stance.t,
    step: ikPlayer.step,
    settled: isSettled(st),
    walk: st.walk !== null,
    velocity: [st.velocity.x, st.velocity.y, st.velocity.z],
    twist: st.twist,
    tilt: st.tilt,
    expression: {
      baseName: st.expression.baseName,
      base: Array.from(st.expression.base),
      target: Array.from(st.expression.target),
      from: Array.from(st.expression.from),
      action: { ...st.expression.action },
      blinkT: st.expression.blinkT,
      blinkWeight: st.expression.blinkWeight,
    },
    aim: aimSnapshot(),
    anim: huge?.animName() ?? "idle",
    legs: pose ? pose.legs : null,
    footY: huge?.footY() ?? 0,
  };
}

// 标准 ease-in-out（smoothstep）：单调平滑，两端速度为 0
function easeTransition(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

function lerpAngle(a: number, b: number, p: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * p;
}

function beginTransitionAnim(next: DemoLevel): void {
  if (!transition.transitioning) return;
  disposePendingLayer();
  clearTransitionTimers();
  lastTransitionTotalMs = null;
  const fromSpec = specOf(transition.level);
  const fromH = huge?.h ?? fromSpec.hugeHeight;
  const fromDist = cameraDist;
  const fromPitch = cameraPitch;
  const fromFov = camera.fov;
  const fromYaw = cameraYaw;
  const toSpec = specOf(next);
  const toYaw = huge?.yaw ?? 0;
  transitionAnim = {
    toLevel: next,
    fromH,
    toH: toSpec.hugeHeight,
    fromDist,
    toDist: toSpec.orbitDist,
    fromPitch,
    toPitch: toSpec.pitchDeg,
    fromFov,
    toFov: toSpec.fovDeg,
    fromYaw,
    toYaw,
    currentH: fromH,
    currentDist: fromDist,
    currentPitch: fromPitch,
    currentFov: fromFov,
    currentYaw: fromYaw,
    elapsed: 0,
    duration: TRANSITION_DURATION,
    startedAtMs: null,
    targetFrameSeen: false,
    clockMode: "wall",
  };
  cameraOverride = null;
}

// 真时间钟：新层加载就绪后才启动 0.6s 过渡计时（避免资产解析阻塞把时长拉长），rAF 与 timer 双驱动
function startTransitionClock(): void {
  const anim = transitionAnim;
  // branch-justification: clockMode 是内部时钟模式枚举（wall=真时间 rAF/timer；manual=advance/step 确定性步进），非业务配置字面量分支
  if (!anim || !transition.transitioning || anim.clockMode === "manual" || anim.startedAtMs !== null) return;
  anim.startedAtMs = performance.now();
  transitionTimer = window.setTimeout(() => {
    transitionTimer = null;
    tickTransitionRealtime();
  }, Math.round(TRANSITION_DURATION * 1000));
}

// 确定性步进路径（advance/step）冻结墙钟：清 600ms timer，之后只由步进 dt 推进过渡时钟
function freezeToManualClock(): void {
  const anim = transitionAnim;
  if (!anim || !transition.transitioning) return;
  // branch-justification: clockMode 内部时钟模式枚举（manual 已冻结则幂等返回）
  if (anim.clockMode === "manual") return;
  if (anim.startedAtMs !== null) tickTransitionRealtime();
  anim.clockMode = "manual";
  if (transitionTimer !== null) {
    clearTimeout(transitionTimer);
    transitionTimer = null;
  }
}

function applyVisualFraming(
  h: number,
  dist: number,
  pitchDeg: number,
  fovDeg: number,
  yaw: number,
  far: number,
): void {
  if (!huge || !orbit) return;
  huge.setHeight(h);
  cameraPitch = pitchDeg;
  cameraDist = Math.round(dist * 100) / 100;
  cameraYaw = yaw;
  const tx = huge.x;
  const ty = HUGE_FOOT_TARGET_Y;
  const tz = huge.z;
  orbit.target.set(tx, ty, tz);
  const pitch = (pitchDeg * Math.PI) / 180;
  camera.position.set(
    tx + dist * Math.cos(pitch) * Math.sin(yaw),
    ty + dist * Math.sin(pitch),
    tz + dist * Math.cos(pitch) * Math.cos(yaw),
  );
  camera.lookAt(tx, ty, tz);
  camera.fov = fovDeg;
  camera.near = CAMERA_NEAR;
  camera.far = far;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

function stepTransitionAnim(dt: number): void {
  const anim = transitionAnim;
  if (!anim) return;
  anim.elapsed = Math.min(anim.duration, anim.elapsed + dt);
  if (anim.elapsed >= anim.duration - 1e-9) anim.elapsed = anim.duration;
  const t = anim.elapsed / anim.duration;
  const p = easeTransition(t);
  anim.currentH = anim.fromH + (anim.toH - anim.fromH) * p;
  anim.currentDist = anim.fromDist + (anim.toDist - anim.fromDist) * p;
  anim.currentPitch = anim.fromPitch + (anim.toPitch - anim.fromPitch) * p;
  anim.currentFov = anim.fromFov + (anim.toFov - anim.fromFov) * p;
  anim.currentYaw = lerpAngle(anim.fromYaw, anim.toYaw, p);
  applyVisualFraming(
    anim.currentH,
    anim.currentDist,
    anim.currentPitch,
    anim.currentFov,
    anim.currentYaw,
    specOf(anim.toLevel).cameraFar,
  );
}

// 过渡时钟：按 seconds 分块（≤TRANSITION_STEP_MAX）完整消耗、不丢余量；返回 elapsed 是否已达 duration
function advanceTransitionClock(seconds: number): boolean {
  let rest = seconds;
  while (
    rest > 1e-9 &&
    transitionAnim !== null &&
    transition.transitioning &&
    transitionAnim.elapsed < transitionAnim.duration
  ) {
    const chunk = Math.min(rest, TRANSITION_STEP_MAX);
    rest -= chunk;
    stepTransitionAnim(chunk);
  }
  return transitionAnim !== null && transitionAnim.elapsed >= transitionAnim.duration - 1e-9;
}

function tickTransitionRealtime(): void {
  const anim = transitionAnim;
  // branch-justification: clockMode 内部时钟模式枚举（manual 步进模式禁止墙钟推进）
  if (!anim || !transition.transitioning || anim.clockMode !== "wall" || anim.startedAtMs === null) return;
  const wallSec = Math.max(0, (performance.now() - anim.startedAtMs) / 1000);
  const target = Math.min(anim.duration, wallSec);
  const delta = target - anim.elapsed;
  if (delta > 1e-9) advanceTransitionClock(delta);
}

function maybeFinishTransition(): boolean {
  if (!transition.transitioning || !transitionAnim || !pendingLayer) return false;
  if (transitionAnim.elapsed < transitionAnim.duration - 1e-9) return false;
  if (pendingLayer.token !== transitionToken) return false;
  return finishTransition();
}

function finishTransition(): boolean {
  if (!pendingLayer || !transitionAnim) return false;
  const { next, token, k7, region } = pendingLayer;
  if (token !== transitionToken || disposed) return false;
  pendingLayer = null;
  const swapT0 = performance.now();
  if (k7) {
    if (regionLayer) {
      regionLayer.dispose();
      regionLayer = null;
    }
    if (k7Layer) {
      k7Layer.dispose();
      k7Layer = null;
    }
    k7Layer = k7;
  } else if (region) {
    if (k7Layer) {
      k7Layer.dispose();
      k7Layer = null;
    }
    if (regionLayer) {
      regionLayer.dispose();
      regionLayer = null;
    }
    regionLayer = region;
  }
  lastFinishSwapMs = Math.round((performance.now() - swapT0) * 100) / 100;
  impactCount = 0;
  hitLog.length = 0;
  drawFrames = 0;
  const spec = specOf(next);
  let nextPos = { x: huge?.x ?? 0, z: huge?.z ?? 0 };
  if (huge) {
    huge.setHeight(spec.hugeHeight);
    const limit = Math.max(0, spec.worldSize / 2 - 20);
    nextPos = {
      x: Math.max(-limit, Math.min(limit, huge.x)),
      z: Math.max(-limit, Math.min(limit, huge.z)),
    };
    huge.setPosition(nextPos.x, nextPos.z);
  }
  const prevStateYaw = huge ? huge.yaw - Math.PI : -Math.PI;
  rebuildIkState(next, nextPos, prevStateYaw);
  const nowMs = performance.now();
  if (transitionAnim) {
    lastTransitionTotalMs = transitionAnim.startedAtMs !== null ? nowMs - transitionAnim.startedAtMs : null;
  }
  applySpec(next);
  transitionAnim = null;
  clearTransitionTimers();
  transition = completeTransition(transition);
  particleLayer?.clear();
  if (!ikMode) updateCamera();
  if (k7Layer) attachL3Layers(true);
  else detachL3Layers();
  syncUi();
  updateHudDom();
  const resolve = transitionDoneResolve;
  transitionDoneResolve = null;
  if (resolve) resolve();
  return true;
}

function restoreVisualForLevel(level: DemoLevel): void {
  applySpec(level);
  if (!ikMode) updateCamera();
}

function enforceCameraGroundClearance(): void {
  if (!orbit) return;
  if (camera.position.y < CAMERA_GROUND_CLEARANCE) {
    camera.position.y = CAMERA_GROUND_CLEARANCE;
    camera.lookAt(orbit.target);
  }
}

function updateCamera(): void {
  if (!huge || !orbit) return;
  if (transition.transitioning && transitionAnim) {
    applyVisualFraming(
      transitionAnim.currentH,
      transitionAnim.currentDist,
      transitionAnim.currentPitch,
      transitionAnim.currentFov,
      transitionAnim.currentYaw,
      specOf(transitionAnim.toLevel).cameraFar,
    );
    return;
  }
  const controls = orbit;
  const level = transition.transitioning && transition.pending !== null ? transition.pending : transition.level;
  const spec = specOf(level);
  if (cameraOverride) {
    cameraYaw = cameraOverride.yaw;
    cameraPitch = cameraOverride.pitch;
    cameraDist = cameraOverride.distance;
    const target = cameraOverride.target ?? null;
    const tx = target ? target.x : huge.x;
    const ty = target ? target.y : HUGE_FOOT_TARGET_Y;
    const tz = target ? target.z : huge.z;
    controls.target.set(tx, ty, tz);
    const pitch = (cameraPitch * Math.PI) / 180;
    camera.position.set(
      tx + cameraDist * Math.cos(pitch) * Math.sin(cameraYaw),
      ty + cameraDist * Math.sin(pitch),
      tz + cameraDist * Math.cos(pitch) * Math.cos(cameraYaw),
    );
    camera.lookAt(tx, ty, tz);
  } else {
    const tx = huge.x;
    const ty = HUGE_FOOT_TARGET_Y;
    const tz = huge.z;
    const dx = tx - controls.target.x;
    const dy = ty - controls.target.y;
    const dz = tz - controls.target.z;
    controls.target.set(tx, ty, tz);
    camera.position.x += dx;
    camera.position.y += dy;
    camera.position.z += dz;
    enforceCameraGroundClearance();
    cameraYaw = controls.getAzimuthalAngle();
    cameraPitch = 90 - (controls.getPolarAngle() * 180) / Math.PI;
    cameraDist = Math.round(camera.position.distanceTo(controls.target) * 100) / 100;
  }
  camera.fov = spec.fovDeg;
  camera.near = CAMERA_NEAR;
  camera.far = spec.cameraFar;
  camera.updateProjectionMatrix();
  if (transition.level >= 4 && regionLayer) regionLayer.update();
}

function processSkillHit(ev: HitEvent, level: DemoLevel, spec: LevelSpec): void {
  if (!huge) return;
  const h = spec.hugeHeight;
  const power = ev.power;
  const foot = ev.foot % 2;
  huge.steps += 1;
  huge.lastFoot = foot;
  // branch-justification: HitEvent.kind 是 IK 技能事件枚举（walk/grind/stomp...），grind 走鞋底摩擦无独立鞋形，无法用配置字段替代事件类型判定
  const shoeShape = ev.kind === "grind" ? null : huge.computeShoeShape(foot);
  const hit = buildHit({
    center: { x: ev.x, y: 0, z: ev.z },
    yaw: huge.yaw,
    h,
    kind: ev.kind,
    power,
    shoeShape,
  });
  // branch-justification: grind 事件可选半径是事件枚举自带语义（HitEvent.radius），非可配置角色/动作名单，无法配置化
  if (ev.kind === "grind" && typeof ev.radius === "number" && ev.radius > 0) {
    hit.d = ev.radius;
    hit.vertical = hitVertical(h, hit.d, power);
  }
  const eventForce = Math.max(0, h * power * spec.forceScale);
  const damageRadius = Math.max(hit.d, h * 0.02);
  // branch-justification: HitEvent.kind 枚举到破坏账本 damageType 的映射（walk→footstep），是领域事件语义映射而非硬编码角色名
  applyDamageEvent(destroyLedger, {
    kind: "footstep",
    minX: hit.center.x - damageRadius,
    minZ: hit.center.z - damageRadius,
    maxX: hit.center.x + damageRadius,
    maxZ: hit.center.z + damageRadius,
    forceSize: eventForce,
    // branch-justification: HitEvent.kind 枚举到破坏账本 damageType 的映射（walk→footstep），是领域事件语义映射而非硬编码角色名
    damageType: ev.kind === "walk" ? "footstep" : ev.kind,
    weaponProfile: { originForce: eventForce },
  });
  compactLedgerEvents(destroyLedger, bootSeed);
  if (level <= 3 && k7Layer) {
    k7Layer.impactAtWorld(hit.center, hit.d, hit.vertical, hit.info);
    // branch-justification: grind 是事件枚举里的摩擦持续事件，只有非 grind 才执行一次性 stamp，属于事件类型不变量
    const stampCalled = ev.kind !== "grind";
    if (stampCalled) k7Layer.stamp(hit.center, huge.yaw, h, hit.d, power, shoeShape);
    impactCount += 1;
    const lastAction = ikState.action;
    hitLog.push({
      kind: ev.kind,
      power,
      h,
      x: hit.center.x,
      z: hit.center.z,
      d: hit.d,
      vertical: hit.vertical,
      yaw: huge.yaw,
      foot,
      shoeShape,
      stampShoeShape: shoeShape,
      stampCalled,
      source: "ik",
      special: lastAction?.special,
    });
    if (hitLog.length > MAX_HIT_LOG) hitLog.splice(0, hitLog.length - MAX_HIT_LOG);
  }
  if (particleLayer) {
    const rollRes = roll(particleStep, spec.particleScale);
    particleStep += 1;
    if (!rollRes) {
      particleLayer.noteDropped();
    } else {
      const fw = huge.footWorld(foot);
      const origin: [number, number, number] = [ev.x, 0.02, ev.z];
      const spawn = particleLayer.spawnRoll(rollRes, origin, fw.plantYaw);
      presetsSeen.add(rollRes.preset);
      lastPreset = rollRes.preset;
      lastParticleSeed = rollRes.seed;
      lastSpawn = spawn;
    }
  }
}

function mapWalkInput(): { x: number; z: number } {
  if (inputOverride) return inputOverride;
  if (walkSession && !walkSession.released) return { x: walkSession.dirX, z: walkSession.dirZ };
  if (ui) return ui.keyboardInput();
  return { x: 0, z: 0 };
}

function syncMapWalkSession(input: { x: number; z: number }): void {
  if (ikMode) return;
  const moving = Math.hypot(input.x, input.z) > 1e-6;
  if (moving) {
    if (!ikState.session || ikState.session.released) {
      if (walkSession && walkSession.steps > 0) {
        ikState = beginWalk(ikState, {
          mode: "direction",
          x: input.x,
          z: input.z,
          steps: walkSession.steps,
        });
      } else {
        ikState = beginWalkHold(ikState, { direction: input });
      }
      return;
    }
    if (ikState.session.hold) {
      const cur = ikState.session;
      if (Math.abs(cur.dirX - input.x) > 1e-4 || Math.abs(cur.dirZ - input.z) > 1e-4) {
        ikState = walkStop(ikState);
        ikState = beginWalkHold(ikState, { direction: input });
      }
    }
    return;
  }
  if (ikState.session && !ikState.session.released) ikState = walkStop(ikState);
}

function simulate(dt: number): void {
  if (!huge || !(dt > 0)) return;
  const l3SimT0 = performance.now();
  const level = transition.level;
  const spec = specOf(level);
  ikState.walkSpeedFactor = ikWalkSpeedFactor(level);
  ikState.worldBoundary = ikWorldBoundary(level);
  const prevAnim = huge.animName();
  if (!ikMode) {
    const input = mapWalkInput();
    syncMapWalkSession(input);
  }
  for (const sub of advanceSubsteps(dt, 0.025)) {
    const out = tickPlayer(ikState, ikPlayer, sub);
    notifyHitCamera(followCamera, out.events, ikPlayer.step);
    ikState = out.state;
    huge.poseState(ikState, sub);
    if (ikMode) updateFollowCamera(camera, ikState, ikPlayer, followCamera, sub);
    for (const ev of out.events) {
      processSkillHit(ev, level, spec);
      // branch-justification: walk 事件计数只针对 walk 事件类型，属于 IK 事件枚举语义，不能配置化
      if (!ikMode && walkSession && !walkSession.released && ev.kind === "walk") {
        walkSession.walked += 1;
      }
    }
  }
  if (!ikMode && walkSession) {
    if (walkSession.remainingSeconds !== null && !walkSession.released) {
      walkSession.remainingSeconds -= dt;
      if (walkSession.remainingSeconds <= 1e-9) {
        ikState = walkStop(ikState);
        walkSession.released = true;
      }
    }
    if (
      walkSession.released ||
      (walkSession.steps > 0 && walkSession.walked >= walkSession.steps) ||
      (ikState.session !== null && ikState.session.released)
    ) {
      walkSession = null;
    }
  }
  const animNow = huge.animName();
  // branch-justification: prevAnim/animNow 是程序化 IK 动画状态枚举（idle/walk），用于步相复位比较，属状态机枚举非可配置名
  if (
    (prevAnim === "idle" || prevAnim === "walk") &&
    (animNow === "idle" || animNow === "walk") &&
    prevAnim !== animNow
  ) {
    const reset = resetWalkPhaseOnRestart(prevAnim, animNow, walkPhase, stepState);
    walkPhase = reset.walkPhase;
    stepState = reset.stepState;
  }
  if (!ikMode) updateCamera();
  if (k7Layer) {
    const tTick = performance.now();
    k7Layer.tick(dt, camera.position);
    l3Timings.k7TickMs = Math.round((l3Timings.k7TickMs + (performance.now() - tTick)) * 100) / 100;
    k7Layer.drawDamageLayers(camera.position);
  }
  drawFrames += 1;
  particleLayer?.tick(dt);
  l3Timings.simMs = Math.round((l3Timings.simMs + (performance.now() - l3SimT0)) * 100) / 100;
}
function sampleFrameStats(nowMs: number): FrameStats {
  const fpsNow = fpsWindow.sample(nowMs);
  return combineRendererStats(renderer.info, fpsNow, nowMs);
}
function renderNow(): void {
  if (disposed) return;
  const t0 = performance.now();
  refreshL3Lod();
  const tRefDone = performance.now();
  renderer.info.reset();
  if (aimHud) updateAimHud(aimHud, computeAim(ikState, ikPlayer));
  const tRenderStart = performance.now();
  renderer.render(scene, camera);
  const t1 = performance.now();
  l3Timings.renderCallMs = Math.round((t1 - tRenderStart) * 100) / 100;
  lastRenderMs = t1 - t0;
  renderedFrames += 1;
  const nowMs = performance.now();
  lastStats = sampleFrameStats(nowMs);
  statsOverlay.update(lastStats, nowMs);
  l3Timings.renderMs = Math.round((performance.now() - t0) * 100) / 100;
  void tRefDone;
}

function hudObject(): HudSnapshot | null {
  if (!ready) return null;
  const level = transition.level;
  const spec = specOf(level);
  const k7 = k7Layer?.stats() ?? null;
  const sign = k7Layer?.signInfo() ?? { retailDerived: false, signParts: 0, signColorHex: "none" };
  const pinfo = particleLayer?.stats() ?? { alive: 0, instances: 0, activeRenderers: [], dropped: 0 };
  return {
    ready,
    error: errorText,
    level,
    levelName: spec.name,
    transitioning: transition.transitioning,
    style: currentStyle(),
    retailDerived: sign.retailDerived,
    signParts: sign.signParts,
    signColorHex: sign.signColorHex,
    implVersion: IMPL_VERSION,
    k7Blocks: k7?.k7Blocks ?? 0,
    k7BuildingBlocks: k7?.k7BuildingBlocks ?? 0,
    k7AliveBlocks: k7?.k7AliveBlocks ?? 0,
    k7NonBuildingBlocks: k7?.k7NonBuildingBlocks ?? 0,
    k7Destroying: (k7?.pending ?? 0) > 0 ? 1 : 0,
    k7Destroyed: k7?.destroyedCells ?? 0,
    destroyedCells: k7?.destroyedCells ?? 0,
    buildingsVisible: visibleCountInternal(),
    destroyed: k7?.destroyedCells ?? 0,
    debris: k7Layer?.debrisCount() ?? 0,
    pending: k7?.pending ?? 0,
    particlesAlive: pinfo.alive,
    particleInstances: pinfo.instances,
    activeRenderers: pinfo.activeRenderers,
    lastPreset,
    lastParticleSeed,
    hugeHeight: transitionAnim && transition.transitioning ? transitionAnim.currentH : spec.hugeHeight,
    hugeX: huge?.x ?? 0,
    hugeZ: huge?.z ?? 0,
    hugeYaw: huge?.yaw ?? 0,
    mmdAnim: huge?.animName() ?? "idle",
    cameraDist,
    fps,
    hitCount: hitLog.length,
    lastHit: hitLog.length > 0 ? hitLog[hitLog.length - 1] : null,
    frames: renderedFrames,
    partsTotal: k7?.partsTotal ?? 0,
    stats: { ...lastStats },
    drawCalls: lastStats.drawCalls,
    walkSpeed: effectiveWalkSpeed(level),
    fastMove,
    lastTransitionTotalMs,
  };
}

function syncUi(): void {
  ui?.setButtons({
    ready,
    transitioning: transition.transitioning,
    style: currentStyle(),
    fastMove,
    ikMode,
  });
  ui?.setStatus(errorText ? `error: ${errorText}` : ready ? "ready" : "loading");
}

function updateHudDom(): void {
  if (!ready) return;
  const hud = hudObject();
  if (!hud) return;
  const lines = [
    `level=${hud.level} ${hud.levelName} style=${hud.style} transitioning=${hud.transitioning}`,
    `k7Blocks=${hud.k7Blocks} buildingsVisible=${hud.buildingsVisible} destroyed=${hud.destroyed}`,
    `huge h=${hud.hugeHeight} pos=(${hud.hugeX.toFixed(1)}, ${hud.hugeZ.toFixed(1)}) anim=${hud.mmdAnim} camDist=${hud.cameraDist}`,
    `hits=${hud.hitCount} particles=${hud.particlesAlive}/${hud.particleInstances} lastPreset=${hud.lastPreset ?? "none"}`,
    `ik mode=${ikMode ? "ik" : "map"} driver=ik p=(${ikState.p.x.toFixed(1)}, ${ikState.p.z.toFixed(1)}) yaw=${ikState.yaw.toFixed(2)} action=${ikState.action?.type ?? "none"} walk=${ikState.walkCount}`,
  ];
  ui?.setHudText(lines.join("\n"));
  updateParamsHud(document, paramsView());
}

let wheelEl: HTMLElement | null = null;
let wheelItems: HTMLElement[] = [];

function updateWheelUi(): void {
  if (!wheelEl) return;
  const wheel = ikPlayer.wheel;
  wheelEl.hidden = !wheel;
  wheelItems.forEach((item, idx) => {
    const angle = idx * Math.PI * 0.4;
    item.style.left = `${50 + Math.sin(angle) * 34}%`;
    item.style.top = `${50 - Math.cos(angle) * 34}%`;
    item.classList.toggle("selected", !!wheel && wheel.picked === idx);
  });
}

function setupWheelUi(): void {
  wheelEl = document.getElementById("wheel");
  wheelItems = wheelEl ? (Array.from(wheelEl.querySelectorAll("span")) as HTMLElement[]) : [];
  updateWheelUi();
}

function exitPointerLockSafe(): void {
  if (typeof document.exitPointerLock === "function") document.exitPointerLock();
}

function touchInfoInternal(): Record<string, unknown> {
  const el = touchPad?.element ?? null;
  const query = (selector: string): HTMLElement | null =>
    el ? (el.querySelector(selector) as HTMLElement | null) : null;
  return {
    supported: isTouchDevice(),
    mounted: !!el,
    id: el?.id ?? null,
    active: ikMode,
    visible: el ? !el.hidden : null,
    htmlTouch: document.documentElement.classList.contains("touch"),
    role: el?.dataset.role ?? null,
    modeText: query('[data-act="mode"]')?.textContent ?? null,
    jumpText: query('[data-act="jump"]')?.textContent ?? null,
    primaryText: query('[data-act="primary"]')?.textContent ?? null,
    skillsHidden: query(".padSkills")?.hidden ?? null,
    skillTexts: el
      ? Array.from(el.querySelectorAll('.padSkills button')).map((b) => b.textContent)
      : [],
    touchAxis: { x: ikPlayer.touchAxis.x, z: ikPlayer.touchAxis.z, run: ikPlayer.touchAxis.run },
  };
}

async function applyLevel(next: DemoLevel, token: number): Promise<boolean> {
  if (disposed || token !== transitionToken) return false;
  const applyT0 = performance.now();
  if (next <= 3) {
    const newLayer = new K7Layer(scene, currentStyle(), bootSeed, next, destroyLedger);
    if (disposed || token !== transitionToken) {
      newLayer.dispose();
      return false;
    }
    pendingLayer = { next, token, k7: newLayer, region: null };
  } else {
    transitionLoads += 1;
    const layer = new RegionLayer(scene, bootSeed, next);
    if (disposed || token !== transitionToken) {
      layer.dispose();
      return false;
    }
    pendingLayer = { next, token, k7: null, region: layer };
  }
  const partialAdvanceSeconds = pendingPartialAdvanceSeconds;
  pendingPartialAdvanceSeconds = null;
  lastApplyLevelMs = Math.round((performance.now() - applyT0) * 100) / 100;
  startTransitionClock();
  let finished = false;
  if (shotMode) {
    // branch-justification: shot mode disables boot rAF, so applyLevel drives deterministic transition clock inline
    if (partialAdvanceSeconds !== null) {
      advanceTransitionClock(Math.min(partialAdvanceSeconds, transitionAnim ? transitionAnim.duration : 0));
      renderNow();
      return true;
    }
    advanceTransitionClock(transitionAnim ? transitionAnim.duration : 0);
    if (transitionAnim) transitionAnim.targetFrameSeen = true;
    finished = maybeFinishTransition();
  } else if (
    transitionAnim &&
    transitionAnim.elapsed >= transitionAnim.duration - 1e-9 &&
    !transitionAnim.targetFrameSeen
  ) {
    finished = false;
  } else {
    finished = maybeFinishTransition();
  }
  if (finished) {
    const rf0 = performance.now();
    renderNow();
    lastFinishRenderMs = Math.round((performance.now() - rf0) * 100) / 100;
  }
  return true;
}
function setStyleInternal(district: District): StyleResult | null {
  if (!DISTRICTS.includes(district)) return null;
  // D16：移除手动风格轮换；风格只由当前焦点 6,144m 区域格决定（styleForWorld），手动按钮不改变风格
  const cur = currentStyle();
  return { district: cur, switched: false, rebuiltBlocks: 0, destroyedCleared: false };
}

function triggerParticleInternal(opts?: FootstepParticleOpts): SpawnRecord | null {
  if (!huge || !particleLayer) return null;
  const spec = specOf(transition.level);
  const rollRes: ParticleRoll | null = roll(particleStep, spec.particleScale);
  particleStep += 1;
  if (!rollRes) {
    particleLayer.noteDropped();
    return null;
  }
  const fw = huge.footWorld(huge.lastFoot);
  const x = opts && typeof opts.x === "number" && Number.isFinite(opts.x) ? opts.x : fw.x;
  const z = opts && typeof opts.z === "number" && Number.isFinite(opts.z) ? opts.z : fw.z;
  const yaw = opts && typeof opts.yaw === "number" && Number.isFinite(opts.yaw) ? opts.yaw : fw.plantYaw;
  const spawn = particleLayer.spawnRoll(rollRes, [x, 0.02, z], yaw);
  presetsSeen.add(rollRes.preset);
  lastPreset = rollRes.preset;
  lastParticleSeed = rollRes.seed;
  lastSpawn = spawn;
  return spawn;
}

function particleInfoInternal(): Record<string, unknown> {
  const st = particleLayer?.stats() ?? { alive: 0, instances: 0, activeRenderers: [], dropped: 0 };
  return {
    stepCounter: particleStep,
    presetsSeen: [...presetsSeen],
    lastPreset,
    lastParticleSeed,
    alive: st.alive,
    instances: st.instances,
    activeRenderers: st.activeRenderers,
    droppedSpawns: st.dropped,
    lastSpawn,
    loadErrors,
  };
}

const demoApi: DemoApi = {
  get ready(): boolean {
    return ready;
  },
  get error(): string | null {
    return errorText;
  },
  hud: () => hudObject(),
  params: () => (ready ? paramsSnapshot(paramsView()) : null),
  meta: () => {
    if (!ready) return null;
    const levelNow = transition.level;
    const visibleBuildings = visibleCountInternal();
    const sign = k7Layer?.signInfo() ?? { retailDerived: false, signParts: 0, signColorHex: "none" };
    const allUrls: string[] = [];
    const pinfo = particleLayer?.stats() ?? { alive: 0, instances: 0, activeRenderers: [], dropped: 0 };
    const k7Stats = k7Layer?.stats() ?? null;
    const k7Meta = k7Layer
      ? {
          ...(k7Stats ?? {}),
          activeKeys: k7Layer.activeKeyList(),
          activeHosts: k7Layer.activeHostCount,
          mountCalls: k7Layer.mountCalls,
          unmountCalls: k7Layer.unmountCalls,
          releaseSyncCalls: k7Layer.releaseSyncCallCount,
          ledgerWrites: k7Layer.ledgerWriteCount,
          ledgerWritesFinal: ledgerWriteBreakdown.final,
          ledgerWritesProgress: ledgerWriteBreakdown.progress,
          hosts: k7Layer.hostSummaries(),
          timings: { ...l3Timings },
        }
      : null;
    return {
      levels: LEVEL_SPECS.map(levelMetaOf),
      seed: bootSeed,
      style: currentStyle(),
      retailDerived: sign.retailDerived,
      signParts: sign.signParts,
      signColorHex: sign.signColorHex,
      implVersion: IMPL_VERSION,
      level: levelNow,
      region: {
        ...regionCountSummary(bootSeed),
        site: regionAt(bootSeed, huge?.x ?? bootFocus.x, huge?.z ?? bootFocus.z),
      },
      hugeScale: hugeScaleOf(levelNow),
      zoom: zoomStateOf(levelNow),
      bootMs,
      layerBuildMs,
      transitionLoads,
      worldData: worldDataStats(getWorldData(bootSeed)),
      k7: k7Meta,
      lod: lodMetaOf(),
      mmd: {
        loaded: !!huge,
        driver: "ik",
        anim: huge?.animName() ?? "idle",
        h: huge?.h ?? specOf(levelNow).hugeHeight,
        clipCount: 0,
      },
      ik: {
        ...ikStateSnapshot(),
        spring: springMetaOf(),
        blinkAvailable: false,
      },
      particles: {
        alive: pinfo.alive,
        instances: pinfo.instances,
        activeRenderers: pinfo.activeRenderers,
        dropped: pinfo.dropped,
      },
      visible: {
        buildings: visibleBuildings,
        fragments: 0,
        buildingCount: visibleBuildings,
      },
      visibleBuildingCount: visibleBuildings,
      destruction: destructionMetaOf(levelNow),
      regionLayer: levelNow === 4 && regionLayer ? regionLayer.stats() : null,
      voxelLayer,
      ledger: { entries: destroyLedger.entries.size, events: destroyLedger.events.length },
      assetUrls: allUrls,
      stats: { ...lastStats },
    };
  },
  zoomIn: () => {
    if (!ready) return null;
    const req = requestZoom(transition, 1);
    if (!req.switched) return { switched: false, level: transition.level };
    transition = req.transition;
    if (transition.pending !== null) beginTransitionAnim(transition.pending);
    syncUi();
    return { switched: true, level: transition.pending ?? transition.level };
  },
  zoomOut: () => {
    if (!ready) return null;
    const req = requestZoom(transition, -1);
    if (!req.switched) return { switched: false, level: transition.level };
    transition = req.transition;
    if (transition.pending !== null) beginTransitionAnim(transition.pending);
    syncUi();
    return { switched: true, level: transition.pending ?? transition.level };
  },
  setLevel: (level: number) => {
    if (!ready) return null;
    const req = requestLevel(transition, level);
    if (!req.switched) return { switched: false, level: transition.level };
    transition = req.transition;
    if (transition.pending !== null) beginTransitionAnim(transition.pending);
    syncUi();
    return { switched: true, level: transition.pending ?? transition.level };
  },
  zoomState: () => {
    if (!ready) return null;
    return { ...zoomStateOf(transition.level) };
  },
  cameraInfo: () => {
    const tg = cameraOverride?.target ?? (orbit ? orbit.target : null);
    return {
      yaw: cameraYaw,
      pitch: cameraPitch,
      distance: cameraDist,
      target: tg ? { x: tg.x, y: tg.y, z: tg.z } : null,
      ikMode,
    };
  },
  stepTransition: (opts?: { advanceSeconds?: number }): Promise<HudSnapshot | null> => {
    if (!ready) return Promise.resolve(null);
    if (pendingStepTransition) return pendingStepTransition;
    if (disposed) return Promise.resolve(null);
    if (!transition.transitioning || transition.pending === null) return Promise.resolve(hudObject());
    const next = transition.pending;
    const token = ++transitionToken;
    const partialRequested =
      !!opts && typeof opts.advanceSeconds === "number" && Number.isFinite(opts.advanceSeconds) && opts.advanceSeconds > 0;
    pendingPartialAdvanceSeconds = partialRequested && opts && typeof opts.advanceSeconds === "number" ? opts.advanceSeconds : null;
    syncUi();
    let self: Promise<HudSnapshot | null> | null = null;
    const promise = (async () => {
      try {
        const outcome = await runLevelTransition(transition, () => applyLevel(next, token));
        if (disposed) return null;
        errorText = outcome.error;
        if (outcome.error !== null) {
          pendingPartialAdvanceSeconds = null;
          disposePendingLayer();
          clearTransitionTimers();
          transitionAnim = null;
          transition = outcome.transition;
          restoreVisualForLevel(transition.level);
          syncUi();
          updateHudDom();
          renderNow();
          return null;
        }
        if (!outcome.applied || token !== transitionToken) {
          pendingPartialAdvanceSeconds = null;
          return hudObject();
        }
        if (transition.transitioning) {
          if (partialRequested) return hudObject();
          await new Promise<void>((resolve) => {
            transitionDoneResolve = resolve;
            armTransitionWatchdog(resolve);
          });
        }
        if (disposed) return null;
        return hudObject();
      } finally {
        if (pendingStepTransition === self) pendingStepTransition = null;
      }
    })();
    self = promise;
    pendingStepTransition = promise;
    return promise;
  },
  setStyle: (district: string) => {
    if (mutatorBlocked()) return null;
    if (!DISTRICTS.includes(district as District)) return null;
    return setStyleInternal(district as District);
  },
  cycleStyle: () => {
    if (mutatorBlocked()) return null;
    return setStyleInternal(currentStyle());
  },
  visibleBuildingCount: () => {
    if (!ready) return null;
    return visibleCountInternal();
  },
  perfInfo: () => {
    if (!ready) return null;
    return {
      level: transition.level,
      stats: { ...lastStats },
      k7: k7Layer?.perfInfo() ?? null,
      ruin: rubbleLayer?.stats() ?? null,
      renderer: {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
      },
      programs: renderer.info.programs?.length ?? 0,
      debris: k7Layer?.debrisCount() ?? 0,
      particles: particleLayer?.stats() ?? null,
      timings: {
        simMs: Math.round(lastSimMs * 100) / 100,
        renderMs: Math.round(lastRenderMs * 100) / 100,
        applyLevelMs: lastApplyLevelMs,
        finishRenderMs: lastFinishRenderMs,
        finishSwapMs: lastFinishSwapMs,
        applySpecMs: lastApplySpecMs,
      },
    };
  },
  damageEvent: (input) => {
    if (!ready || disposed) return null;
    if (!input || typeof input !== "object" || !Number.isFinite(input.minX)) return null;
    const ev = applyDamageEvent(destroyLedger, input);
    compactLedgerEvents(destroyLedger, bootSeed);
    if (transition.level <= 3 && k7Layer) k7Layer.refreshFromLedger();
    renderNow();
    return { seq: ev.seq, kind: ev.kind, entries: destroyLedger.entries.size, events: destroyLedger.events.length };
  },
  damageEntity: (key, forceSize, opts) => {
    if (!ready || disposed) return null;
    if (typeof key !== "string" || !Number.isFinite(forceSize) || forceSize <= 0) return null;
    const hit: V2Hit = { forceSize, originForce: forceSize };
    const entry = applyDirectHit(destroyLedger, bootSeed, key, hit);
    if (!entry) return null;
    const state = resolveEntityState(destroyLedger, bootSeed, key);
    if (transition.level <= 3 && k7Layer) k7Layer.refreshFromLedger();
    renderNow();
    return {
      key,
      damageType: opts?.damageType ?? "debug-direct",
      hp: state?.hp ?? 0,
      maxHp: state?.maxHp ?? 0,
      collapsed: state?.collapsed ?? false,
      stage: state?.stage ?? null,
      entries: destroyLedger.entries.size,
    };
  },
  entityState: (key) => {
    if (!ready || typeof key !== "string") return null;
    const state = resolveEntityState(destroyLedger, bootSeed, key);
    return state ? { ...state, deadParts: [...state.deadParts] } : null;
  },
  blockInfo: (key) => {
    if (!ready || !k7Layer || typeof key !== "string") return null;
    const info = k7Layer.blockInfo(key);
    if (!info) return null;
    return { ...info, rubbleMound: rubbleLayer ? rubbleLayer.hasMoundFor(key) : false };
  },
  lodInfoOf: (key) => {
    if (!ready || typeof key !== "string") return null;
    const parsed = parseEntityKey(key);
    if (!parsed) return null;
    const extId = lodExtIdOf(parsed.worldCol, parsed.worldRow);
    const idx = lodEngine.getIndex();
    const dense = idx.denseIndexOfExt(extId);
    const result = lodEngine.getResult();
    const ruin = rubbleLayer ? rubbleLayer.infoOf(key) : null;
    return {
      key,
      lodId: extId,
      inIndex: dense >= 0,
      floors: dense >= 0 ? idx.floors[dense] : -1,
      tier: dense < 0 ? L3_LOD_OFF : idx.tier[dense],
      selected: dense >= 0 && (idx.selectedMask[dense] & 1) !== 0,
      visible: dense >= 0 && (idx.visibleMask[dense] & 1) !== 0,
      active: !!k7Layer && k7Layer.hasActiveKey(key),
      blockSerial: k7Layer ? k7Layer.blockSerialOf(key) : null,
      ruin,
      ruinVisible: ruin?.visible === true,
      ruinDetail: ruin?.detail ?? -1,
      ruinFamily: ruin?.family ?? "none",
      hostResidue: k7Layer ? k7Layer.hostRubbleResidueOf(key) : null,
      selectionVersion: result.selectionVersion,
      visibilityVersion: result.visibilityVersion,
    };
  },
  ledgerInfo: () => {
    if (!ready) return null;
    return {
      entries: destroyLedger.entries.size,
      events: destroyLedger.events.length,
      keys: [...destroyLedger.entries.keys()],
    };
  },
  regionInfo: () => {
    if (!ready) return null;
    const summary = regionCountSummary(bootSeed);
    return {
      ...summary,
      site: regionAt(bootSeed, huge?.x ?? bootFocus.x, huge?.z ?? bootFocus.z),
      sites: generateRegionMap(bootSeed),
    };
  },
  showRegionOverview: (show) => {
    if (!ready) return null;
    const existingRoot = document.getElementById("region-overview-root");
    if (!show) {
      existingRoot?.remove();
      document.getElementById("region-overview-canvas")?.remove();
      document.getElementById("region-overview-legend")?.remove();
      return { shown: false };
    }
    const summary = regionCountSummary(bootSeed);
    const full = fullRegionMap(bootSeed);
    let root = existingRoot as HTMLDivElement | null;
    let canvas = document.getElementById("region-overview-canvas") as HTMLCanvasElement | null;
    if (!root || !canvas) {
      root = document.createElement("div");
      root.id = "region-overview-root";
      root.style.position = "fixed";
      root.style.inset = "0";
      root.style.zIndex = "5";
      root.style.background = "#0e1216";
      canvas = document.createElement("canvas");
      canvas.id = "region-overview-canvas";
      canvas.width = 1024;
      canvas.height = 1024;
      canvas.style.position = "absolute";
      canvas.style.left = "50%";
      canvas.style.top = "50%";
      canvas.style.transform = "translate(-50%, -50%)";
      root.appendChild(canvas);
      const legend = document.createElement("div");
      legend.id = "region-overview-legend";
      legend.style.position = "absolute";
      legend.style.left = "16px";
      legend.style.bottom = "16px";
      legend.style.padding = "10px 12px";
      legend.style.background = "rgba(0, 0, 0, 0.72)";
      legend.style.border = "1px solid rgba(255, 255, 255, 0.35)";
      legend.style.color = "#f2f2f2";
      legend.style.font = "13px/1.7 monospace";
      legend.style.zIndex = "6";
      const swatch = (color: string) =>
        `<span style="display:inline-block;width:12px;height:12px;background:${color};vertical-align:middle;margin-right:6px"></span>`;
      legend.innerHTML =
        `<div style="font-weight:bold;margin-bottom:4px">区域总览 · ${summary.stats.cells} 格 / ${summary.stats.provinces} 省</div>` +
        `<div>${swatch("#e8a33d")}city 城市 (${summary.stats.city})</div>` +
        `<div>${swatch("#6fc5d8")}town 城镇 (${summary.stats.town})</div>` +
        `<div>${swatch("#4f9e5a")}nature 自然 (${summary.stats.nature})</div>` +
        `<div>${swatch("#c8c8c8")}道路</div>` +
        `<div>${swatch("#ff4d6d")}省界 (${summary.stats.provinces} 省)</div>`;
      root.appendChild(legend);
      document.body.appendChild(root);
    }
    const cssSize = Math.max(1, Math.floor(Math.min(window.innerWidth, window.innerHeight)));
    canvas.style.width = `${cssSize}px`;
    canvas.style.height = `${cssSize}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const side = 1024;
    const scale = side / WORLD_SIZE_REF;
    const px = (x: number) => (x + 49152) * scale;
    const py = (z: number) => (z + 49152) * scale;
    ctx.fillStyle = "#0e1216";
    ctx.fillRect(0, 0, side, side);
    const colors: Record<string, string> = { city: "#e8a33d", town: "#6fc5d8", nature: "#4f9e5a" };
    const minPx = 10;
    const rects: Record<string, number> = { city: 0, town: 0, nature: 0 };
    for (const s of full.sites) {
      const w = Math.max(minPx, (s.maxX - s.minX) * scale);
      const x0 = px(s.centerX) - w / 2;
      const y0 = py(s.centerZ) - w / 2;
      ctx.fillStyle = colors[s.kind] ?? "#888";
      ctx.fillRect(x0, y0, w, w);
      ctx.strokeStyle = "rgba(10, 12, 14, 0.85)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, w - 1);
      rects[s.kind] = (rects[s.kind] ?? 0) + 1;
    }
    ctx.strokeStyle = "#ff4d6d";
    ctx.lineWidth = 8;
    let provinceLines = 0;
    for (let i = 0; i <= 4; i += 1) {
      const p = (i / 4) * side;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, side);
      ctx.moveTo(0, p);
      ctx.lineTo(side, p);
      ctx.stroke();
      provinceLines += 2;
    }
    const img = ctx.getImageData(0, 0, side, side).data;
    const palette: Array<[string, number, number, number]> = [
      ["city", 232, 163, 61],
      ["town", 111, 197, 216],
      ["nature", 79, 158, 90],
      ["road", 200, 200, 200],
      ["province", 255, 77, 109],
      ["forest", 46, 107, 58],
    ];
    const pixels: Record<string, number> = { city: 0, town: 0, nature: 0, road: 0, province: 0, forest: 0, background: 0 };
    for (let i = 0; i < img.length; i += 4) {
      const r = img[i];
      const g = img[i + 1];
      const b = img[i + 2];
      let hit = false;
      for (const [name, pr, pg, pb] of palette) {
        if (Math.abs(r - pr) <= 6 && Math.abs(g - pg) <= 6 && Math.abs(b - pb) <= 6) {
          pixels[name] += 1;
          hit = true;
          break;
        }
      }
      if (!hit && Math.abs(r - 14) <= 6 && Math.abs(g - 18) <= 6 && Math.abs(b - 22) <= 6) pixels.background += 1;
    }
    return {
      shown: true,
      stats: summary.stats,
      layout: { canvasSize: side, cssSize, aspect: 1 },
      legend: ["city", "town", "nature", "road", "province"],
      drawStats: {
        cityPixels: pixels.city,
        townPixels: pixels.town,
        naturePixels: pixels.nature,
        roadPixels: pixels.road,
        provincePixels: pixels.province,
        forestPixels: pixels.forest,
        backgroundPixels: pixels.background,
        provinceLines,
        siteRects: rects,
      },
    };
  },
  setInput: (input) => {
    if (mutatorBlocked()) return null;
    inputOverride = normalizeDirection({ direction: input });
    walkSession = null;
    return inputOverride;
  },
  releaseInput: () => {
    if (mutatorBlocked()) return null;
    inputOverride = null;
    if (walkSession) {
      walkSession.released = true;
      walkSession = null;
    }
    ui?.clearKeys();
    return true;
  },
  walk: (opts) => {
    if (mutatorBlocked()) return null;
    const d = normalizeDirection({ direction: opts?.direction });
    const steps = opts?.steps !== undefined ? normalizeWalkSteps(opts.steps) : 0;
    const secondsRaw = opts?.seconds;
    const seconds =
      typeof secondsRaw === "number" && Number.isFinite(secondsRaw) && secondsRaw > 0
        ? Math.min(10, secondsRaw)
        : 0;
    if (d.x === 0 && d.z === 0) {
      inputOverride = null;
      walkSession = null;
      return { mode: "direction", steps: 0, seconds };
    }
    inputOverride = null;
    walkSession = {
      dirX: d.x,
      dirZ: d.z,
      steps,
      walked: 0,
      released: false,
      remainingSeconds: seconds > 0 ? seconds : null,
    };
    if (ikState.action?.held) {
      ikState = releaseCharge(ikState, { yaw: ikPlayer.yaw, pitch: ikPlayer.pitch }).state;
    }
    if (ikState.session && !ikState.session.released) ikState = walkStop(ikState);
    ikState =
      steps > 0
        ? beginWalk(ikState, { mode: "direction", x: d.x, z: d.z, steps, expression: opts?.expression })
        : beginWalkHold(ikState, { direction: d, expression: opts?.expression });
    return { mode: "direction", steps, seconds, direction: d };
  },
  walkHold: (opts) => {
    if (mutatorBlocked()) return null;
    if (ikState.action?.held) {
      ikState = releaseCharge(ikState, { yaw: ikPlayer.yaw, pitch: ikPlayer.pitch }).state;
    }
    if (ikState.session && !ikState.session.released) ikState = walkStop(ikState);
    ikState = beginWalkHold(ikState, opts as Parameters<typeof beginWalkHold>[1]);
    return {
      hold: true,
      direction: ikState.session ? { x: ikState.session.dirX, z: ikState.session.dirZ } : null,
      hitable: ikState.session?.hitable !== false,
    };
  },
  walkStop: () => {
    if (mutatorBlocked()) return null;
    ikState = walkStop(ikState);
    walkSession = null;
    inputOverride = null;
    return { stopped: true, released: ikState.session?.released === true };
  },
  idle: () => {
    if (mutatorBlocked()) return null;
    inputOverride = null;
    if (walkSession) {
      walkSession.released = true;
      walkSession = null;
    }
    if (ikState.session && !ikState.session.released) ikState = walkStop(ikState);
    ui?.clearKeys();
    return true;
  },
  // 过渡中 advance/step 不返回 null：冻结墙钟后仅由步进 dt 确定性推进过渡时钟；到 duration 且新层就绪即完成终态并返回 hud
  advance: (seconds) => {
    if (!ready || disposed) return null;
    const total = normalizeAdvanceSeconds(seconds);
    if (transition.transitioning) {
      freezeToManualClock();
      const reached = advanceTransitionClock(total);
    if (reached && transitionAnim) {
      transitionAnim.targetFrameSeen = true;
      maybeFinishTransition();
    }
      renderNow();
      syncUi();
      updateHudDom();
      return hudObject();
    }
    let simulated = false;
    l3Timings.simMs = 0;
    l3Timings.k7TickMs = 0;
    for (let rest = total; rest > 1e-6; rest -= 0.025) {
      simulate(Math.min(rest, 0.025));
      simulated = true;
    }
    if (!simulated && !ikMode) updateCamera();
    renderNow();
    const tHud = performance.now();
    syncUi();
    updateHudDom();
    const hudOut = hudObject();
    l3Timings.hudMs = Math.round((performance.now() - tHud) * 100) / 100;
    return hudOut;
  },
  step: (seconds?: number) => {
    if (!ready || disposed) return null;
    const amount =
      typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
        ? normalizeAdvanceSeconds(seconds)
        : 1 / 60;
    if (transition.transitioning) {
      freezeToManualClock();
      const reached = advanceTransitionClock(amount);
      if (reached && transitionAnim) {
        transitionAnim.targetFrameSeen = true;
        maybeFinishTransition();
      }
      renderNow();
      syncUi();
      updateHudDom();
      return hudObject();
    }
    let simulated = false;
    for (let rest = amount; rest > 1e-6; rest -= 0.025) {
      simulate(Math.min(rest, 0.025));
      simulated = true;
    }
    if (!simulated && !ikMode) updateCamera();
    renderNow();
    syncUi();
    updateHudDom();
    return hudObject();
  },
  hitLog: () => {
    if (!ready) return null;
    return hitLog.slice();
  },
  damageInfo: () => {
    if (!ready) return null;
    const st = k7Layer?.stats() ?? {
      k7Blocks: 0,
      k7BuildingBlocks: 0,
      k7AliveBlocks: 0,
      k7NonBuildingBlocks: 0,
      partsTotal: 0,
      partsDead: 0,
      pending: 0,
      collapsed: 0,
      destroyedCells: 0,
      failedBlocks: 0,
      failedZeroBlocks: 0,
      aliveLoadBearing: 0,
    };
    return {
      impactCount,
      pending: st.pending,
      collapsed: st.collapsed,
      partsDead: st.partsDead,
      partsTotal: st.partsTotal,
      k7Blocks: st.k7Blocks,
      k7BuildingBlocks: st.k7BuildingBlocks,
      k7AliveBlocks: st.k7AliveBlocks,
      k7NonBuildingBlocks: st.k7NonBuildingBlocks,
      draws: drawFrames,
      destroyedCells: st.destroyedCells,
      failedBlocks: st.failedBlocks,
      failedZeroBlocks: st.failedZeroBlocks,
      aliveLoadBearing: st.aliveLoadBearing,
    };
  },
  shoeInfo: () => {
    if (!ready) return null;
    return {
      soleShapes: huge?.soleShapes ?? null,
      shoeShape: huge?.lastShoeShape ?? null,
      source: huge?.shoeSource ?? "fallback-sample",
      fallbackReason: huge?.shoeFallbackReason ?? null,
    };
  },
  particleInfo: () => {
    if (!ready) return null;
    return particleInfoInternal();
  },
  triggerFootstepParticle: (opts) => {
    if (mutatorBlocked()) return null;
    return triggerParticleInternal(opts);
  },
  clearParticles: () => {
    if (mutatorBlocked()) return null;
    particleLayer?.clear();
    lastSpawn = null;
    return particleInfoInternal();
  },
  setRubbleLimit: (limit, intensity) => {
    if (!ready || !k7Layer) return null;
    return k7Layer.setRubbleLimit(limit, intensity);
  },
  impactAt: (x, z, opts) => {
    if (!ready || !k7Layer || transition.level !== 3) return null;
    if (mutatorBlocked()) return null;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const d = typeof opts?.d === "number" && Number.isFinite(opts.d) && opts.d > 0 ? opts.d : 11;
    const vertical =
      typeof opts?.vertical === "number" && Number.isFinite(opts.vertical) && opts.vertical > 0 ? opts.vertical : 8;
    const height =
      typeof opts?.height === "number" && Number.isFinite(opts.height) && opts.height > 0 ? opts.height : 44;
    const power = typeof opts?.power === "number" && Number.isFinite(opts.power) ? opts.power : 0.5;
    k7Layer.impactAtWorld({ x, y: 0, z }, d, vertical, { kind: "walk", height, power });
    impactCount += 1;
    renderNow();
    return demoApi.damageInfo();
  },
  mmdInfo: () => {
    if (!ready) return null;
    const spec = specOf(transition.level);
    return {
      loaded: !!huge,
      error: null,
      driver: "ik",
      anim: huge?.animName() ?? "idle",
      h: transitionAnim && transition.transitioning ? transitionAnim.currentH : spec.hugeHeight,
      clips: [],
      vmdRequests: 0,
      walkDuration: 0,
      idleTime: 0,
      walkTime: 0,
      idleTimeScale: 1,
      walkTimeScale: 1,
      mixerTimeScale: 1,
      phase: walkPhase,
      lastFoot: huge?.lastFoot ?? 0,
      steps: huge?.steps ?? 0,
      stepCount: huge?.steps ?? 0,
      shoeSource: huge?.shoeSource ?? null,
      shoeDebug: huge?.shoeDebug ?? null,
      footY: huge?.footY() ?? 0,
      ik: {
        ...ikStateSnapshot(),
        spring: springMetaOf(),
        blinkAvailable: false,
      },
    };
  },
  ikState: () => (ready ? ikStateSnapshot() : null),
  setIkMode: (on: boolean) => {
    if (!ready || disposed) return null;
    ikMode = !!on;
    if (orbit) orbit.enabled = !ikMode;
    if (ikMode) {
      if (ikState.session && !ikState.session.released) ikState = walkStop(ikState);
      ikState.session = null;
      ikState.velocity.set(0, 0, 0);
      walkSession = null;
      inputOverride = null;
      ikPlayer.keys.clear();
      ikPlayer.wheel = null;
      ikPlayer.yaw = ikState.yaw;
      ui?.clearKeys();
      updateWheelUi();
      resetFollowCamera(followCamera, ikState.p);
      updateFollowCamera(camera, ikState, ikPlayer, followCamera, 0);
    } else {
      exitPointerLockSafe();
      ikPlayer.keys.clear();
      ikPlayer.wheel = null;
      lastIkMouse = null;
      inputOverride = null;
      walkSession = null;
      if (ikState.action?.held) {
        ikState = releaseCharge(ikState, { yaw: ikPlayer.yaw, pitch: ikPlayer.pitch }).state;
      }
      if (ikState.session && !ikState.session.released) ikState = walkStop(ikState);
      ui?.clearKeys();
      playerWheelClose(ikPlayer);
      updateWheelUi();
      updateCamera();
    }
    touchPad?.setVisible(ikMode);
    touchPad?.sync();
    syncUi();
    updateHudDom();
    return { ikMode, orbitEnabled: orbit?.enabled ?? false };
  },
  special: (index) => {
    if (!ready || disposed || mutatorBlocked()) return null;
    if (!Number.isInteger(index) || index < 0 || index > 4) return null;
    const res = playerSpecial(ikState, ikPlayer, index);
    ikState = res.state;
    touchPad?.sync();
    return { started: res.started, action: ikStateSnapshot().action };
  },
  setStance: (target) => {
    if (!ready || disposed || mutatorBlocked()) return false;
    const res = requestStance(ikState, target);
    ikState = res.state;
    touchPad?.sync();
    return res.started;
  },
  setExpression: (name, weight = 1, fadeMs = 250) => {
    if (!ready || disposed) return false;
    return setExpressionState(ikState.expression, name, weight, fadeMs);
  },
  toggleStep: () => {
    if (!ready || disposed || mutatorBlocked()) return null;
    const res = playerToggleStep(ikState, ikPlayer);
    ikState = res.state;
    followCamera.weight = 0;
    followCamera.linger = 0;
    touchPad?.sync();
    syncUi();
    updateHudDom();
    return { step: ikPlayer.step, toggled: res.toggled, message: res.message };
  },
  aimInfo: () => (ready ? aimSnapshot() : null),
  touchInfo: () => (ready ? touchInfoInternal() : null),
  skill: (name, opts) => {
    if (!ready || disposed || mutatorBlocked()) return null;
    // branch-justification: __demo.skill(name) 是外部调试 API，name 为技能枚举标识字符串，须校验类型后分派
    if (typeof name !== "string" || isActionBusy(ikState)) return null;
    const footOpt =
      opts?.foot === 0 || opts?.foot === 1 || opts?.foot === "next" ? opts.foot : "next";
    const tx = typeof opts?.x === "number" && Number.isFinite(opts.x) ? opts.x : undefined;
    const tz = typeof opts?.z === "number" && Number.isFinite(opts.z) ? opts.z : undefined;
    // branch-justification: skill API 技能名枚举（stomp/charge/jump）分派到对应 IK 启动函数，非按角色名写分支
    if (name === "stomp" || name === "charge") {
      let gx = tx;
      let gz = tz;
      if (gx === undefined || gz === undefined) {
        const idx = footOpt === 0 || footOpt === 1 ? footOpt : ikState.next;
        gx = ikState.feet[idx].x;
        gz = ikState.feet[idx].z;
      }
      // branch-justification: skill API 技能名枚举（stomp/charge）选择对应 IK 启动函数；已在上一分支限定枚举域
      const res =
        name === "stomp"
          ? beginStomp(ikState, { x: gx, z: gz, foot: footOpt })
          : beginCharge(ikState, { x: gx, z: gz, foot: footOpt });
      if (res.ignored) return null;
      ikState = res.state;
      return {
        started: true,
        kind: name,
        goal: res.goal,
        clamped: res.clamped,
        action: ikStateSnapshot().action,
      };
    }
    // branch-justification: skill API 技能名枚举 jump 分派到 beginPlayerAction，属动作枚举分派
    if (name === "jump") {
      const res = beginPlayerAction(ikState, ikPlayer, "jump");
      if (!res.started) return null;
      ikState = res.state;
      return { started: true, kind: "jump", action: ikStateSnapshot().action };
    }
    return null;
  },
  releaseSkill: () => {
    if (!ready || disposed) return null;
    const res = releaseCharge(ikState, { yaw: ikPlayer.yaw, pitch: ikPlayer.pitch });
    if (!res.released) return null;
    ikState = res.state;
    return { released: true, action: ikStateSnapshot().action };
  },
  focus: (x, z, frameBudget = false) => {
    if (mutatorBlocked() || !huge) return null;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const spec = specOf(transition.level);
    const limit = ikWorldBoundary(transition.level);
    const cx = Math.max(-limit, Math.min(limit, x));
    const cz = Math.max(-limit, Math.min(limit, z));
    const prevYaw = ikState.yaw;
    huge.setPosition(cx, cz);
    rebuildIkState(transition.level, { x: cx, z: cz }, prevYaw);
    // branch-justification: debug/probe 观测用可选 frameBudget 透传，默认 false 保持原行为
    void frameBudget;
    if (ikMode) updateFollowCamera(camera, ikState, ikPlayer, followCamera, 0);
    else updateCamera();
    renderNow();
    updateHudDom();
    return hudObject();
  },
  setCamera: (opts) => {
    if (mutatorBlocked()) return null;
    const t = opts.target;
    const target =
      t && Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isFinite(t.z)
        ? { x: t.x, y: t.y, z: t.z }
        : null;
    cameraOverride = {
      yaw: typeof opts.yaw === "number" && Number.isFinite(opts.yaw) ? opts.yaw : cameraYaw,
      pitch: typeof opts.pitch === "number" && Number.isFinite(opts.pitch) ? opts.pitch : cameraPitch,
      distance:
        typeof opts.distance === "number" && Number.isFinite(opts.distance) ? opts.distance : cameraDist,
      target,
    };
    if (!ikMode) updateCamera();
    renderNow();
    return { yaw: cameraYaw, pitch: cameraPitch, distance: cameraDist };
  },
  hugeDebug: () => {
    if (!ready || !huge) return null;
    huge.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(huge.root);
    const meshes: Array<Record<string, unknown>> = [];
    huge.root.traverse((obj) => {
      const anyMesh = obj as unknown as {
        isMesh?: boolean;
        isSkinnedMesh?: boolean;
        geometry?: { getAttribute?: (n: string) => { count: number } | undefined };
        material?: unknown;
        frustumCulled?: boolean;
      };
      if (!anyMesh.isMesh && !anyMesh.isSkinnedMesh) return;
      const matRaw = Array.isArray(anyMesh.material)
        ? (anyMesh.material as unknown[])[0]
        : anyMesh.material;
      const mat = matRaw as
        | { type?: string; visible?: boolean; opacity?: number; transparent?: boolean; map?: unknown }
        | undefined;
      const posAttr = anyMesh.geometry?.getAttribute?.("position");
      meshes.push({
        name: obj.name,
        type: obj.type,
        isSkinnedMesh: !!anyMesh.isSkinnedMesh,
        visible: obj.visible,
        frustumCulled: anyMesh.frustumCulled,
        vertexCount: posAttr?.count ?? 0,
        matType: mat?.type,
        matVisible: mat?.visible,
        opacity: mat?.opacity,
        transparent: mat?.transparent,
        hasMap: !!mat?.map,
      });
    });
    camera.updateMatrixWorld();
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let behind = false;
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          const p = new THREE.Vector3(x, y, z).project(camera);
          if (p.z < -1 || p.z > 1) behind = true;
          const sx = (p.x * 0.5 + 0.5) * window.innerWidth;
          const sy = (-p.y * 0.5 + 0.5) * window.innerHeight;
          if (sx < minX) minX = sx;
          if (sx > maxX) maxX = sx;
          if (sy < minY) minY = sy;
          if (sy > maxY) maxY = sy;
        }
      }
    }
    const projW = Math.max(0, maxX - minX);
    const projH = Math.max(0, maxY - minY);
    const projected = {
      minX,
      minY,
      maxX,
      maxY,
      width: projW,
      height: projH,
      area: projW * projH,
      behind,
      viewport: [window.innerWidth, window.innerHeight],
    };
    const footNow = huge.footWorld(huge.lastFoot);
    return {
      pos: [huge.x, huge.z],
      footPos: [footNow.x, footNow.z],
      yaw: huge.yaw,
      h: huge.h,
      rootVisible: huge.root.visible,
      rootScale: [huge.root.scale.x, huge.root.scale.y, huge.root.scale.z],
      box: { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] },
      projected,
      meshes,
      anim: huge.animName(),
      shoeDebug: huge.shoeDebug,
      camera: { pos: [camera.position.x, camera.position.y, camera.position.z], fov: camera.fov, dist: cameraDist },
    };
  },
  setHugeVisible: (visible: boolean) => {
    if (!ready || !huge) return null;
    huge.root.visible = !!visible;
    return true;
  },
  setRenderScale: (ratio: number) => {
    if (!ready) return null;
    const r = typeof ratio === "number" && Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
    renderer.setPixelRatio(r);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderNow();
    return true;
  },
  projectPoint: (x: number, y: number, z: number) => {
    if (!ready) return null;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
    camera.updateMatrixWorld();
    const v = new THREE.Vector3(x, y, z).project(camera);
    const sx = (v.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
    return {
      x: sx,
      y: sy,
      ndcX: v.x,
      ndcY: v.y,
      ndcZ: v.z,
      viewport: [window.innerWidth, window.innerHeight],
      inside:
        sx >= 0 && sx <= window.innerWidth && sy >= 0 && sy <= window.innerHeight && v.z >= -1 && v.z <= 1,
    };
  },
  reset: () => {
    if (mutatorBlocked()) return null;
    // 先清账本再重建 K7 层：k7Layer.reset 会按账本回放废墟/rubble。
    clearAll(destroyLedger);
    rubbleLayer?.clear();
    if (transition.level <= 3 && k7Layer) {
      k7Layer.reset(huge?.x ?? 0, huge?.z ?? 0);
      detachL3Layers();
    } else {
      regionLayer?.reset();
    }
    hitLog.length = 0;
    impactCount = 0;
    drawFrames = 0;
    particleLayer?.clear();
    lastSpawn = null;
    inputOverride = null;
    walkSession = null;
    stepState = { stepIndex: 0, prevPhase: 0 };
    walkPhase = 0;
    particleStep = 0;
    presetsSeen.clear();
    lastPreset = null;
    lastParticleSeed = null;
    const resetPos = { x: huge?.x ?? 0, z: huge?.z ?? 0 };
    const resetStateYaw = huge ? huge.yaw - Math.PI : -Math.PI;
    ikPlayer = createPlayerState({ yaw: resetStateYaw });
    rebuildIkState(transition.level, resetPos, resetStateYaw);
    resetOrbitFraming(transition.level);
    lastIkMouse = null;
    playerWheelClose(ikPlayer);
    updateWheelUi();
    touchPad?.clear();
    touchPad?.sync();
    if (ikMode) updateFollowCamera(camera, ikState, ikPlayer, followCamera, 0);
    else updateCamera();
    syncUi();
    updateHudDom();
    renderNow();
    return hudObject();
  },
  dispose: () => {
    if (!ready) return null;
    if (disposed) return { disposed: true, listenersRemoved: 0 };
    disposed = true;
    exitPointerLockSafe();
    transitionToken += 1;
    transitionAnim = null;
    disposePendingLayer();
    clearTransitionTimers();
    const resolveDone = transitionDoneResolve;
    transitionDoneResolve = null;
    if (resolveDone) resolveDone();
    if (rafId) cancelAnimationFrame(rafId);
    let removed = 0;
    if (orbit) {
      orbit.dispose();
      orbit = null;
    }
    removed += ui?.dispose() ?? 0;
    if (resizeHandler) {
      window.removeEventListener("resize", resizeHandler);
      removed += 1;
      resizeHandler = null;
    }
    if (pagehideHandler) {
      window.removeEventListener("pagehide", pagehideHandler);
      removed += 1;
      pagehideHandler = null;
    }
    if (ikInputCleanup) {
      ikInputCleanup();
      ikInputCleanup = null;
      removed += 7;
    }
    if (touchPad) {
      removed += touchPad.dispose();
      touchPad = null;
    }
    if (aimHud) {
      disposeAimHud(aimHud);
      aimHud = null;
    }
    k7Layer?.dispose();
    k7Layer = null;
    regionLayer?.dispose();
    regionLayer = null;
    detachL3Layers();
    aggregateLayer?.dispose();
    aggregateLayer = null;
    rubbleLayer?.dispose();
    rubbleLayer = null;
    particleLayer?.dispose();
    particleLayer = null;
    huge?.dispose();
    huge = null;
    scene.remove(ground);
    groundGeometry.dispose();
    groundMaterial.dispose();
    scene.remove(hemiLight);
    scene.remove(ambientLight);
    scene.remove(dirLight);
    statsOverlay.dispose();
    renderer.dispose();
    return { disposed: true, listenersRemoved: removed };
  },
};

(window as unknown as { __demo?: DemoApi }).__demo = demoApi;
(window as unknown as { __DEMO_SCENE__?: THREE.Scene }).__DEMO_SCENE__ = scene;

function frame(now: number): void {
  if (disposed) return;
  rafId = requestAnimationFrame(frame);
  lastFrameTickAt = performance.now();
  const raw = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Math.min(0.09, raw > 0 ? raw : 0.016);
  fps = dt > 0 ? Math.round(1 / dt) : fps;
  const simStart = performance.now();
  if (!transition.transitioning) {
    simulate(dt);
  } else {
    tickTransitionRealtime();
    if (transitionAnim && transitionAnim.elapsed >= transitionAnim.duration - 1e-9) {
      if (!transitionAnim.targetFrameSeen) {
        // 先渲染一帧终值（hugeHeight/cameraDist 到终态），下一帧再翻转层
        transitionAnim.targetFrameSeen = true;
      } else {
        maybeFinishTransition();
      }
    }
  }
  lastSimMs = performance.now() - simStart;
  renderNow();
  if (renderedFrames % 10 === 0) {
    syncUi();
    updateHudDom();
  }
}

let lastTime = performance.now();

const IK_KEY_CODES = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyR",
  "KeyE",
  "KeyG",
  "Space",
  "ShiftLeft",
  "ControlLeft",
]);
const ikCanvas = renderer.domElement;
const onIkKeyDown = (ev: KeyboardEvent) => {
  if (!ikMode || !ready || disposed) return;
  if (!IK_KEY_CODES.has(ev.code)) return;
  if (ev.code === "Space") ev.preventDefault();
  const res = playerKeyDown(ikState, ikPlayer, ev.code, { repeat: ev.repeat });
  ikState = res.state;
  if (ev.code === "KeyG") {
    followCamera.weight = 0;
    followCamera.linger = 0;
    touchPad?.sync();
  }
};
const onIkKeyUp = (ev: KeyboardEvent) => {
  if (!ikMode) return;
  playerKeyUp(ikPlayer, ev.code);
};
const onIkBlur = () => {
  if (!ikMode) return;
  if (ikPlayer.wheel) {
    playerWheelClose(ikPlayer);
    updateWheelUi();
  }
  lastIkMouse = null;
  const res = playerBlur(ikState, ikPlayer);
  ikState = res.state;
  touchPad?.clear();
};
const onIkMouseDown = (ev: MouseEvent) => {
  if (!ikMode || !ready || disposed) return;
  if (
    document.pointerLockElement !== ikCanvas &&
    typeof ikCanvas.requestPointerLock === "function"
  ) {
    try {
      const lock = ikCanvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (lock && typeof lock.catch === "function") lock.catch(() => {});
    } catch {
      /* ignore */
    }
  }
  if (ev.button === 0 || ev.button === 1 || ev.button === 2) {
    ev.preventDefault();
    lastIkMouse = { x: ev.clientX, y: ev.clientY };
    const res = playerPress(ikState, ikPlayer, ev.button);
    ikState = res.state;
    updateWheelUi();
  }
};
const onIkMouseUp = (ev: MouseEvent) => {
  if (!ikMode || !ready || disposed) return;
  if (ev.button === 1 && ikPlayer.wheel) {
    ev.preventDefault();
    const res = playerWheelRelease(ikState, ikPlayer);
    ikState = res.state;
    updateWheelUi();
    return;
  }
  if (ev.button === 0) {
    const res = playerRelease(ikState, ikPlayer);
    ikState = res.state;
  }
};
const onIkMouseMove = (ev: MouseEvent) => {
  if (!ikMode || !ready || disposed) return;
  let dx = 0;
  let dy = 0;
  if (document.pointerLockElement === ikCanvas) {
    dx = ev.movementX || 0;
    dy = ev.movementY || 0;
  } else {
    if (ev.target !== ikCanvas) {
      lastIkMouse = null;
      return;
    }
    const prev = lastIkMouse;
    lastIkMouse = { x: ev.clientX, y: ev.clientY };
    if (!prev) return;
    dx = ev.clientX - prev.x;
    dy = ev.clientY - prev.y;
  }
  if (!dx && !dy) return;
  if (ikPlayer.wheel) {
    playerWheelMove(ikPlayer, dx, dy);
    updateWheelUi();
  } else {
    playerPointerLook(ikState, ikPlayer, dx, dy);
  }
};
const onIkContextMenu = (ev: MouseEvent) => {
  if (ikMode) ev.preventDefault();
};
window.addEventListener("keydown", onIkKeyDown);
window.addEventListener("keyup", onIkKeyUp);
window.addEventListener("blur", onIkBlur);
window.addEventListener("mousemove", onIkMouseMove);
ikCanvas.addEventListener("mousedown", onIkMouseDown);
window.addEventListener("mouseup", onIkMouseUp);
ikCanvas.addEventListener("contextmenu", onIkContextMenu);
ikInputCleanup = () => {
  window.removeEventListener("keydown", onIkKeyDown);
  window.removeEventListener("keyup", onIkKeyUp);
  window.removeEventListener("blur", onIkBlur);
  window.removeEventListener("mousemove", onIkMouseMove);
  ikCanvas.removeEventListener("mousedown", onIkMouseDown);
  window.removeEventListener("mouseup", onIkMouseUp);
  ikCanvas.removeEventListener("contextmenu", onIkContextMenu);
};

ui = new Ui({
  onZoomIn: () => {
    const res = demoApi.zoomIn();
    if (res && res.switched) void demoApi.stepTransition();
  },
  onZoomOut: () => {
    const res = demoApi.zoomOut();
    if (res && res.switched) void demoApi.stepTransition();
  },
  onStyleCycle: () => {
    demoApi.cycleStyle();
    updateHudDom();
  },
  onReset: () => {
    demoApi.reset();
  },
  onFastMove: () => {
    if (!ready || disposed) return;
    fastMove = !fastMove;
    syncUi();
    updateHudDom();
  },
  onApplyParams: (style, seed) => {
    window.location.assign(buildParamsUrl(window.location.href, { style, seed }));
  },
  onToggleIkMode: () => {
    demoApi.setIkMode(!ikMode);
  },
  onIkSkill: (name) => {
    demoApi.skill(name);
    updateHudDom();
  },
  onIkRelease: () => {
    demoApi.releaseSkill();
    updateHudDom();
  },
  onToggleStep: () => {
    demoApi.toggleStep();
  },
  onIkSpecial: (index) => {
    demoApi.special(index);
    updateHudDom();
  },
  onWalkHoldStart: () => {
    demoApi.walkHold({ direction: { x: 0, z: -1 } });
    updateHudDom();
  },
  onWalkHoldStop: () => {
    demoApi.walkStop();
    updateHudDom();
  },
  onSetStance: (target) => {
    demoApi.setStance(target);
    updateHudDom();
  },
  onSetExpression: (name) => {
    // branch-justification: 表达式名枚举 neutral 表示未做表情（权重 0），其余表情权重 1，属表情枚举语义
    demoApi.setExpression(name, name === "neutral" ? 0 : 1, 250);
    updateHudDom();
  },
  isIkMode: () => ikMode,
});
ui.setParamControls(currentStyle(), bootSeed);
resizeHandler = () => {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  if (!ikMode) updateCamera();
};
window.addEventListener("resize", resizeHandler);
pagehideHandler = () => {
  demoApi.dispose();
};
window.addEventListener("pagehide", pagehideHandler);
syncUi();

const warmParticleKeepAlive: any[] = [];
let warmParticleViewsOwned: Array<{ inst: any; view: any }> = [];

// 连续调用 __demoWarmup 的成本口径：每次调用先清理上次预热 view/keepAlive 再完整重跑一次预热，
// 成本 = 一次完整预热（无累积、无泄漏）；不加「无变更跳过」保护是因为探针 reset 后依赖清理式重跑保持 A8 为 0ms。
async function warmupL3Programs(): Promise<void> {
  if (!k7Layer || !rubbleLayer) return;
  if (particleLayer) {
    const views = (particleLayer as any).views as Map<number, any> | undefined;
    for (const prev of warmParticleViewsOwned) {
      try {
        prev.view?.object?.removeFromParent?.();
      } catch {
        // best-effort cleanup of previous warmup view
      }
      views?.delete?.(prev.inst.id);
    }
  }
  warmParticleViewsOwned = [];
  warmParticleKeepAlive.length = 0;
  const warmParticleViews: Array<{ inst: any; view: any }> = [];
  await rubbleLayer.ready;
  const mats: THREE.Material[] = [];
  const seen = new Set<THREE.Material>();
  const add = (mat: any) => {
    if (!mat) return;
    if (Array.isArray(mat)) {
      for (const m of mat) add(m);
      return;
    }
    if (seen.has(mat)) return;
    seen.add(mat);
    mats.push(mat);
  };
  for (const mat of await k7Layer.collectWarmupMaterials()) add(mat);
  for (const mat of rubbleLayer.collectWarmupMaterials()) add(mat);
  scene.traverse((obj: any) => {
    if (obj?.material) add(obj.material);
  });
  if (particleLayer && warmParticleViews.length === 0) {
    const seenEffectKinds = new Set<string>();
    const origCreate = particleLayer.system.onCreate;
    particleLayer.system.onCreate = (inst: any) => {
      origCreate?.(inst);
      const view = (particleLayer as any).views.get(inst.id);
      if (view) warmParticleViews.push({ inst, view });
    };
    try {
      for (const [ref, def] of effectDefs) {
        const compiled = compileEffect(def);
        const key = `${compiled.rendererType}|${compiled.blend}|${compiled.texture ?? ""}|${compiled.geometry ?? ""}`;
        if (seenEffectKinds.has(key)) continue;
        seenEffectKinds.add(key);
        try {
          particleLayer.system.spawnEffect(ref);
        } catch {
          // effect warmup is best-effort
        }
      }
    } finally {
      particleLayer.system.onCreate = origCreate;
    }
  }
  const group = new THREE.Group();
  group.name = "k7-program-warmup";
  group.position.set(0, -10000, 0);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]), 3));
  geo.setAttribute("atlasRect", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1]), 4));
  const identity = new THREE.Matrix4();
  const white = new THREE.Color(1, 1, 1);
  const needsInstancing = (mat: any): boolean => {
    const fn = mat?.onBeforeCompile;
    if (typeof fn !== "function") return false;
    const src = String(fn);
    return src.indexOf("instanceMatrix") >= 0 || src.indexOf("USE_INSTANCING") >= 0;
  };
  for (const mat of mats) {
    const anyMat = mat as any;
    if (anyMat.isSpriteMaterial) {
      const sprite = new THREE.Sprite(mat as THREE.SpriteMaterial);
      sprite.frustumCulled = false;
      sprite.position.set(0, -1000, 0);
      sprite.visible = true;
      group.add(sprite);
      continue;
    }
    if (!needsInstancing(mat)) {
      // Mesh 与 InstancedMesh 的 program 缓存键不同（instancing 参数）；两者都预热。
      // 依赖 instanceMatrix 的自定义 shader 只能贴 InstancedMesh，贴 Mesh 会编译报错。
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.visible = true;
      group.add(mesh);
    }
    for (const withColor of [false, true]) {
      const inst = new THREE.InstancedMesh(geo, mat, 1);
      inst.frustumCulled = false;
      inst.receiveShadow = true;
      inst.setMatrixAt(0, identity);
      if (withColor) inst.setColorAt(0, white);
      inst.count = 1;
      inst.visible = true;
      group.add(inst);
    }
  }
  scene.add(group);
  const cleanupRubbleWarm = rubbleLayer.warmupShow();
  try {
    const wtex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    wtex.needsUpdate = true;
    for (const hasMap of [false, true]) {
      for (const hasAlpha of [false, true]) {
        for (const alphaTest of [0, 0.026]) {
        for (const toneMapped of [true, false]) {
        for (const flip of [false, true]) {
          for (const side of [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]) {
            if (hasAlpha && !hasMap) continue;
            const wmat = new THREE.MeshBasicMaterial({
              color: 0xffffff,
              map: hasMap ? wtex : null,
              alphaMap: hasAlpha ? wtex : null,
              alphaTest,
              toneMapped,
              side,
            });
            warmParticleKeepAlive.push(wmat);
            const wm = new THREE.Mesh(geo, wmat);
            wm.frustumCulled = false;
            wm.visible = true;
            if (flip) wm.scale.set(-1, 1, 1);
            group.add(wm);
            for (const withColor of [false, true]) {
              const wim = new THREE.InstancedMesh(geo, wmat, 1);
              wim.frustumCulled = false;
              wim.visible = true;
              wim.setMatrixAt(0, identity);
              if (withColor) wim.setColorAt(0, white);
              wim.count = 1;
              group.add(wim);
            }
          }
        }
        }
        }
      }
    }
    for (const withAlpha of [false, true]) {
      for (const toneMapped of [true, false]) {
        for (const side of [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]) {
          const rmat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            map: wtex,
            alphaMap: withAlpha ? wtex : null,
            alphaTest: 0.026,
            transparent: true,
            opacity: 0.86,
            depthWrite: false,
            toneMapped,
            side,
            polygonOffset: true,
            polygonOffsetFactor: -0.18,
            polygonOffsetUnits: -1,
          });
          warmParticleKeepAlive.push(rmat);
          const rm = new THREE.Mesh(geo, rmat);
          rm.frustumCulled = false;
          rm.visible = true;
          group.add(rm);
          for (const withColor of [false, true]) {
            const rim = new THREE.InstancedMesh(geo, rmat, 1);
            rim.frustumCulled = false;
            rim.visible = true;
            rim.setMatrixAt(0, identity);
            if (withColor) rim.setColorAt(0, white);
            rim.count = 1;
            group.add(rim);
          }
        }
      }
    }
    const anyRenderer = renderer as any;
    if (typeof anyRenderer.compileAsync === "function") await anyRenderer.compileAsync(scene, camera);
    else renderer.compile(scene, camera);
    anyRenderer.render(scene, camera);
  } catch {
    try {
      renderer.compile(scene, camera);
      (renderer as any).render(scene, camera);
    } catch {
      // warmup is best-effort; runtime render still compiles as fallback
    }
  } finally {
    cleanupRubbleWarm();
    if (particleLayer) {
      const keepIds = new Set(warmParticleViews.map((x) => x.inst.id));
      const insts = particleLayer.system.instances;
      for (let i = insts.length - 1; i >= 0; i -= 1) {
        if (keepIds.has(insts[i].id)) insts.splice(i, 1);
      }
      for (const x of warmParticleViews) {
        if (x.view?.object) {
          x.view.object.visible = false;
          if (x.view.object.material) warmParticleKeepAlive.push(x.view.object.material);
        }
      }
      warmParticleViewsOwned = warmParticleViews;
    }
    scene.remove(group);
    for (const child of group.children) {
      if ((child as any).isInstancedMesh) (child as any).dispose?.();
    }
    geo.dispose();
  }
}

// branch-justification: ①仅本机（localhost/回环）且非 shot 模式下暴露 __demoWarmup 调试入口，是本机探针/dev 门控；hostname 回环字面量是浏览器自带环境判断，没有配置字段可表达 ②配置化需服务端下发变量，超出单机 demo 范围
// 重复调用语义：清理上次预热产物后完整重跑一次（成本按次发生、无累积），见 warmupL3Programs 注释。
const isLocalHost =
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1" ||
  window.location.hostname === "[::1]";
if (isLocalHost && !shotMode) (window as any).__demoWarmup = warmupL3Programs;

async function boot(): Promise<void> {
  const t0 = performance.now();
  try {
    const source: ModSource = {
      readText: async (rel: string) => {
        const res = await fetch(`mods/${rel}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status} for mods/${rel}`);
        return await res.text();
      },
    };
    const { registry, errors } = await loadMods(source);
    if (errors.length > 0) {
      loadErrors = errors.map((e) => `${e.code}:${e.path}:${e.message}`);
      throw new Error(`particle mods load failed: ${loadErrors.join("; ")}`);
    }
    for (const mod of registry.particleMods.values()) {
      for (const effectId of Object.keys(mod.effects)) {
        effectDefs.set(`${mod.id}#${effectId}`, mod.effects[effectId]);
      }
    }
    k7Layer = new K7Layer(scene, currentStyle(), bootSeed, 3, destroyLedger);
    aggregateLayer = new AggregateLayer(scene);
    rubbleLayer = new RubbleLayer(scene, {}, k7Layer.rubbleMapTexture());
    const tb = performance.now();
    layerBuildMs = performance.now() - tb;
    const asset = await loadCharacter(modelFromQuery());
    huge = new HugeView(scene, asset, specOf(3).hugeHeight);
    huge.setPosition(bootFocus.x, bootFocus.z);
    ikPlayer = createPlayerState({ yaw: -Math.PI });
    followCamera = createFollowCameraState();
    rebuildIkState(3, { x: bootFocus.x, z: bootFocus.z }, -Math.PI);
    aimHud = createAimHud(scene);
    setupWheelUi();
    touchPad = createTouchPad({
      isReady: () => ready,
      getState: () => ikState,
      setState: (s) => {
        ikState = s;
      },
      getPlayer: () => ikPlayer,
      isIkMode: () => ikMode,
      onModeToggle: () => {
        const res = playerToggleStep(ikState, ikPlayer);
        ikState = res.state;
        followCamera.weight = 0;
        followCamera.linger = 0;
        touchPad?.sync();
      },
    });
    touchPad.setVisible(ikMode);
    particleLayer = new ParticleLayer(scene, (ref) => effectDefs.get(ref) ?? null);
    applySpec(3);
    updateCamera();
    attachL3Layers(true);
    await warmupL3Programs();
    bootMs = performance.now() - t0;
    ready = true;
    touchPad?.sync();
    syncUi();
    updateHudDom();
    renderNow();
    if (!shotMode) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(frame);
    }
  } catch (e) {
    errorText = String((e as { message?: string })?.message ?? e);
    syncUi();
    console.error("v3-1-1-demo boot failed", e);
  }
}

void boot();
