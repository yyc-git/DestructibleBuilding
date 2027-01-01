// 独立单栋建筑 LOD 切换 demo：真实 k7 楼 5 档生产几何 + v2 屏幕占比切档（selectLODLevel）。
// 下列切档纯函数逐字移植自 packages/meta3d-jiehuo-abstract/src/lod/lod2/LODLevelSelection.ts:5-61，
// 原函数保持纯函数、无改动（tsconfig rootDir 限制外部 import 会报 TS6059，故按 brief 内联原文）。
import * as THREE from "three";
export type lodLevelFunc = (specificState: unknown, referenceSide: number) => number
export let DEFAULT_REFERENCE_SIDE = 3
export let computeAreaSide = (width: number, height: number, depth: number): number => {
	const meanProjectedArea = (width * height + height * depth + depth * width) / 2
	return Math.sqrt(Math.max(0, meanProjectedArea))
}
export let computeAreaFactor = (areaSide: number): number => {
	if (!(areaSide > 0)) {
		return 1
	}

	const factor = 64 / (areaSide * areaSide)
	return factor > 1 ? 1 : (factor < 0.0625 ? 0.0625 : factor)
}
export let computeAreaThresholds = (
	levels: Array<lodLevelFunc>,
	specificState: unknown,
	referenceSide: number,
	out: Array<number> = [],
): Array<number> => {
	out.length = levels.length

	for (let i = 0; i < levels.length; i++) {
		out[i] = levels[i](specificState, referenceSide)
	}

	return out
}
export let selectLODLevel = (screenArea: number, areaThresholds: Array<number>): number => {
	for (let i = 0; i < areaThresholds.length; i++) {
		if (screenArea >= areaThresholds[i]) {
			return i
		}
	}

	return -1
}
import {
  BASE_AREA_SIDE,
  L3_LOD_BANDS,
  L3_LOD_NONE,
  L3LodIndex,
  lodExtIdOf,
  type LodRepresentation,
  type LodSectorBuilding,
  type LodSectorSource,
} from "./core/lodPlan";
import { windowBlockSpecAt } from "./core/l3Window";
import { LAYOUT_SEED, type WindowBlock } from "./core/layout";
import { BLOCK_FOOTPRINT, FLOOR_H } from "./gen/layout";
import {
  applyWorldFields,
  createGenCity,
  createGenSharedAssets,
  kindForSpec,
  runGenBuilding,
  type GenSharedAssets,
} from "./core/genBlock";
import { makeK7Block, type BlockLike } from "./core/k7Destroy";
import {
  K7_HOST_MAX_TIER,
  collectDeadItems,
  k7LodKeepLevelOf,
  packBatchMesh,
  type K7PackLod,
} from "./render/k7Build";
import { mergeK7Batches } from "./render/k7BatchMerge";
import { AggregateLayer } from "./render/aggregateLayer";
import type { LodDiag, LodResult } from "./render/lodEngine";

interface LodItem {
  b?: { type?: string };
  m?: { elements?: ArrayLike<number> };
  __k7Block?: string;
  __k7PartKind?: string;
  __k7PartIndex?: number;
  __k7Type?: string;
  __k7LodLevel?: number;
  __k7Slot?: number;
  __k7Tier?: number;
}

interface LodPart {
  kind?: string;
  id?: number;
  x?: number;
  y?: number;
  z?: number;
  dead?: boolean;
  items?: LodItem[];
}

interface LodBlock extends BlockLike {
  parts: LodPart[];
  __k7LodId?: number;
  __k7Key?: string;
  __k7BatchItems?: Record<string, LodItem[]>;
}

interface TierView {
  group: THREE.Group;
  tris: number;
}

type LodMode = "auto" | "manual";

interface BandState {
  index: number;
  representation: LodRepresentation;
  radiusM: number;
  hystM: number;
  refDistanceM: number;
  refHystM: number;
  triTarget: number;
  tri: number;
}

export interface LodSwitchState {
  ready: boolean;
  buildingCount: number;
  buildingKey: string;
  buildingOptions: string[];
  building: {
    key: string;
    worldCol: number;
    worldRow: number;
    floors: number;
    district: string;
    x: number;
    z: number;
    width: number;
    height: number;
    depth: number;
  };
  tier: number;
  tierName: LodRepresentation;
  rawLevel: number;
  mode: LodMode;
  dist: number;
  pitchDeg: number;
  areaSide: number;
  areaFactor: number;
  screenArea: number;
  cameraPosition: number[];
  cameraQuaternion: number[];
  cameraMatrixFinite: boolean;
  thresholds: number[];
  thresholdMultiplier: number;
  tri: number;
  bands: BandState[];
}

export interface LodSwitchApi {
  state(): LodSwitchState;
  setBuilding(key: string): void;
  setCameraView(yawDeg: number, pitchDeg: number, dist: number): void;
  setDist(dist: number): void;
  setTier(tier: number): void;
  prevTier(): void;
  nextTier(): void;
  setMode(mode: LodMode): void;
  setThresholdMultiplierForTest(multiplier: number): void;
}

declare global {
  interface Window {
    __lodSwitch?: LodSwitchApi;
  }
}

export const LOD_CAP_BASE_FLOORS = 4;
export const LOD_CAP_BASE = [10000, 5000, 2500, 1000] as const;
export const LOD_CAP_AGGREGATE = 12;
export function lodTierCapForFloors(floors: number, tier: number): number {
  if (tier >= LOD_CAP_BASE.length) return LOD_CAP_AGGREGATE;
  return Math.round((LOD_CAP_BASE[tier] * floors) / LOD_CAP_BASE_FLOORS);
}

const BUILDING_KEYS = ["b:1541,1560", "b:72,1055", "b:95,481", "b:1540,1539"] as const;
const DIST_MIN = 0;
const DIST_MAX = 3500;
const DEFAULT_DIST = 28;
const PITCH_DEG = 35;
const WHEEL_ZOOM_RATE = 0.0012;

function specOfKey(key: string): WindowBlock {
  const match = /^b:(\d+),(\d+)$/.exec(key);
  if (!match) throw new Error(`invalid building key ${key}`);
  const spec = windowBlockSpecAt(LAYOUT_SEED, Number(match[1]), Number(match[2]));
  if (!spec) throw new Error(`no real k7 building at ${key}`);
  return spec;
}

function buildingKeyOf(spec: WindowBlock): string {
  return `b:${spec.col},${spec.row}`;
}

function geometryTriangleCount(geo: THREE.BufferGeometry | null | undefined): number {
  if (!geo) return 0;
  const index = geo.getIndex();
  if (index) return Math.floor(index.count / 3);
  const pos = geo.getAttribute("position");
  return pos ? Math.floor(pos.count / 3) : 0;
}

function groupTriangleCount(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const tri = geometryTriangleCount(obj.geometry);
    if (tri <= 0) return;
    const instances = obj instanceof THREE.InstancedMesh ? obj.count : 1;
    tris += tri * instances;
  });
  return tris;
}

function createBlockForTier(spec: WindowBlock, key: string, lodId: number, city: ReturnType<typeof createGenCity>["city"]): LodBlock {
  const base = makeK7Block({
    x: spec.x,
    z: spec.z,
    floors: spec.floors,
    kind: kindForSpec(spec),
    retail: spec.retail,
    traditional: spec.traditional,
    style: spec.style,
    variant: spec.variant,
    design: spec.design,
  });
  const block: LodBlock = {
    ...base,
    parts: base.parts as LodPart[],
    __k7LodId: lodId,
    __k7Key: key,
    __k7BatchItems: {},
  };
  applyWorldFields(block, spec);
  runGenBuilding(city, spec, block);
  const batchItems: Record<string, LodItem[]> = {};
  for (const part of block.parts) {
    for (const item of part.items ?? []) {
      const itemType = item.b?.type;
      item.__k7Block = key;
      item.__k7PartKind = part.kind;
      item.__k7PartIndex = part.id;
      item.__k7Type = itemType;
      item.__k7LodLevel = k7LodKeepLevelOf(part, block, itemType, item);
      // branch-justification: ①item.b?.type 是 gen Batch 冻结数据字段，运行时可能为 undefined，需类型收窄才能作 __k7BatchItems 键；②无配置字段可表达，String() 会造出 "undefined" 伪键。
      if (typeof itemType === "string" && itemType.length > 0) {
        const list = batchItems[itemType];
        if (list) list.push(item);
        else batchItems[itemType] = [item];
      }
    }
  }
  block.__k7BatchItems = batchItems;
  return block;
}

function buildK7TierView(spec: WindowBlock, tier: number, shared: GenSharedAssets): TierView {
  const group = new THREE.Group();
  group.name = `k7-tier-${tier}`;
  const key = `b:${spec.col},${spec.row}`;
  const lodId = lodExtIdOf(spec.col, spec.row);
  const { city } = createGenCity(group, spec.district, { shared });
  for (const name of ["wall", "oak", "tile", "concrete", "trim", "shoji"]) {
    const mat = city.mats[name] as THREE.Material | undefined;
    if (mat) mat.side = THREE.DoubleSide;
  }
  const block = createBlockForTier(spec, key, lodId, city);
  mergeK7Batches(city);
  const deadItems = collectDeadItems(city);
  const ownedGeometries = new Set<unknown>();
  const lod: K7PackLod = {
    blocks: [block],
    tierOf: (id: number) => (id === lodId ? tier : L3_LOD_NONE),
    visibleOf: (id: number) => id === lodId,
  };
  for (const batchKey of Object.keys(city.batches)) {
    packBatchMesh(city, group, batchKey, ownedGeometries, deadItems, lod);
  }
  return { group, tris: groupTriangleCount(group) };
}

function createZeroDiag(): LodDiag {
  return {
    allocations: 0,
    sectorVisits: 0,
    sectorCacheBuilds: 0,
    addedSectors: 0,
    removedSectors: 0,
    addedCandidates: 0,
    removedCandidates: 0,
    keysCreated: 0,
    recompute: 0,
    selectionRecomputes: 0,
    selectionSkips: 0,
    cellTests: 0,
    boxTests: 0,
    tested: 0,
    culled: 0,
    visible: 0,
    frustumCellTests: 0,
    frustumBoxTests: 0,
    frustumRecomputes: 0,
    frustumCacheHits: 0,
    planVisits: 0,
    sortComparisons: 0,
  };
}

function makeLodResult(extId: number, tier: number, version: number): LodResult {
  const visibleIndices = new Uint32Array(1);
  visibleIndices[0] = extId;
  const selectedByTier = new Int32Array(L3_LOD_BANDS.length);
  selectedByTier[tier] = 1;
  const visibleByTier = new Int32Array(L3_LOD_BANDS.length);
  visibleByTier[tier] = 1;
  const visibleTierVersion = new Int32Array(L3_LOD_BANDS.length);
  visibleTierVersion[tier] = version;
  return {
    selectionVersion: version,
    visibilityVersion: version,
    visibleIndices,
    visibleCount: 1,
    visibleAdded: new Uint32Array(0),
    visibleAddedCount: 0,
    visibleRemoved: new Uint32Array(0),
    visibleRemovedCount: 0,
    visibleTierVersion,
    visibleMask: new Uint8Array(1),
    tierMask: new Uint8Array(1),
    selectedCount: 1,
    selectedByTier,
    visibleByTier,
    triUsedByTier: new Int32Array(L3_LOD_BANDS.length),
    ledgerRevision: 0,
    stats: createZeroDiag(),
  };
}

export function thresholdsForRadius(radiusMValues: readonly number[]): number[] {
  return radiusMValues.map((radiusM) => {
    const ratio = BASE_AREA_SIDE / radiusM;
    return ratio * ratio;
  });
}

export function screenAreaAt(areaSide: number, dist: number): number {
  const ratio = areaSide / Math.max(dist, 1e-6);
  return ratio * ratio;
}

function requiredHtmlElement<T extends HTMLElement>(id: string, ctor: new () => T): T {
  const el = document.getElementById(id);
  if (!(el instanceof ctor)) throw new Error(`missing element #${id}`);
  return el;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function bootstrap(): void {
  const canvas = requiredHtmlElement("view", HTMLCanvasElement);
  const panel = requiredHtmlElement("lod-panel", HTMLDivElement);
  void panel;
  const tierButtonsEl = requiredHtmlElement("tier-buttons", HTMLDivElement);
  const buildingButtonsEl = requiredHtmlElement("building-buttons", HTMLDivElement);
  const prevButton = requiredHtmlElement("btn-prev", HTMLButtonElement);
  const nextButton = requiredHtmlElement("btn-next", HTMLButtonElement);
  const autoToggle = requiredHtmlElement("auto-toggle", HTMLInputElement);
  const slider = requiredHtmlElement("dist-slider", HTMLInputElement);
  const distLabel = requiredHtmlElement("dist-label", HTMLSpanElement);
  const hudTier = requiredHtmlElement("hud-tier", HTMLDivElement);
  const hudRep = requiredHtmlElement("hud-rep", HTMLDivElement);
  const hudTri = requiredHtmlElement("hud-tri", HTMLDivElement);
  const hudDist = requiredHtmlElement("hud-dist", HTMLDivElement);
  const hudScreen = requiredHtmlElement("hud-screen", HTMLDivElement);
  const hudThreshold = requiredHtmlElement("hud-threshold", HTMLDivElement);
  const hudMode = requiredHtmlElement("hud-mode", HTMLDivElement);
  const hudBuilding = requiredHtmlElement("hud-building", HTMLDivElement);
  const hudNote = requiredHtmlElement("hud-note", HTMLDivElement);

  let spec = specOfKey(BUILDING_KEYS[0]);
  let key = buildingKeyOf(spec);
  let extId = lodExtIdOf(spec.col, spec.row);
  let buildingHeight = (spec.floors + 1) * FLOOR_H;
  const buildingWidth = BLOCK_FOOTPRINT;
  const buildingDepth = BLOCK_FOOTPRINT;
  let areaSide = computeAreaSide(buildingWidth, buildingHeight, buildingDepth);
  let areaFactor = computeAreaFactor(areaSide);
  let baseThresholds = thresholdsForRadius(L3_LOD_BANDS.map((band) => band.radiusM));

  const scene = new THREE.Scene();
  scene.name = "lod-switch-scene";
  scene.background = new THREE.Color(0x0d0f14);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);

  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / Math.max(1, window.innerHeight), 0.05, 12000);
  const target = new THREE.Vector3(spec.x, buildingHeight * 0.5, spec.z);

  const buildingRoot = new THREE.Group();
  buildingRoot.name = "lod-building";
  scene.add(buildingRoot);

  const groundGeometry = new THREE.PlaneGeometry(400, 400);
  const groundMaterial = new THREE.MeshLambertMaterial({ color: 0x63774f });
  const ground = new THREE.Mesh(groundGeometry, groundMaterial);
  ground.name = "ground";
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(spec.x, 0, spec.z);
  scene.add(ground);

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x6f7a70, 1.4);
  scene.add(hemiLight);
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
  scene.add(ambientLight);
  const dirLight = new THREE.DirectionalLight(0xffffff, 2.0);
  dirLight.position.set(spec.x + 300, 600, spec.z + 200);
  scene.add(dirLight);

  const shared = createGenSharedAssets(true);

  let k7Views: TierView[] = [];
  const buildViews = (s: WindowBlock): TierView[] => {
    const views: TierView[] = [];
    for (let tier = 0; tier <= K7_HOST_MAX_TIER; tier += 1) {
      const view = buildK7TierView(s, tier, shared);
      view.group.visible = false;
      views.push(view);
    }
    return views;
  };
  k7Views = buildViews(spec);
  for (const view of k7Views) buildingRoot.add(view.group);

  let aggregateLayer = new AggregateLayer(scene);
  buildingRoot.add(aggregateLayer.group);

  let sectorBuilding: LodSectorBuilding = {
    key,
    worldCol: spec.col,
    worldRow: spec.row,
    x: spec.x,
    z: spec.z,
    floors: spec.floors,
    district: spec.district,
  };
  let lodSource: LodSectorSource = {
    forEachBuilding(_sx: number, _sz: number, visit: (b: LodSectorBuilding) => void): void {
      visit(sectorBuilding);
    },
  };
  let lodIndex = new L3LodIndex(lodSource);
  lodIndex.addSector(0, 0);
  let dense = lodIndex.denseIndexOfExt(extId);
  if (dense < 0) throw new Error(`failed to register building candidate ${key}`);

  let versionCounter = 0;
  let mode: LodMode = "auto";
  let currentTier = 0;
  let dist = DEFAULT_DIST;
  let viewYawRad = 0.6;
  let viewPitchDeg = PITCH_DEG;
  let thresholdMultiplier = 1;
  let rawLevel = 0;
  let ready = false;

  const aggregateTier = L3_LOD_BANDS.length - 1;
  lodIndex.tier[dense] = aggregateTier;
  aggregateLayer.applyLod(
    makeLodResult(extId, aggregateTier, ++versionCounter),
    lodIndex,
    0,
    null,
    LAYOUT_SEED,
  );
  const aggregateTri = aggregateLayer.stats().triangles;
  aggregateLayer.clear();

  const bandTris: number[] = L3_LOD_BANDS.map((_band, index) => {
    if (index <= K7_HOST_MAX_TIER) return k7Views[index].tris;
    if (index === aggregateTier) return aggregateTri;
    return 0;
  });

  const bands: BandState[] = L3_LOD_BANDS.map((band, index) => ({
    index,
    representation: band.representation,
    radiusM: band.radiusM,
    hystM: band.hystM,
    refDistanceM: band.refDistanceM,
    refHystM: band.refHystM,
    triTarget: lodTierCapForFloors(spec.floors, index),
    tri: bandTris[index],
  }));

  const buildingButtons: HTMLButtonElement[] = [];
  for (const bkey of BUILDING_KEYS) {
    const bspec = specOfKey(bkey);
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.buildingKey = bkey;
    button.textContent = `${bspec.district} ${bspec.kind} ${bspec.floors}F${bspec.traditional ? " 传统" : ""} (${bspec.col},${bspec.row})`;
    button.addEventListener("click", () => {
      setBuildingInternal(bkey);
    });
    buildingButtonsEl.appendChild(button);
    buildingButtons.push(button);
  }

  const tierButtons: HTMLButtonElement[] = [];
  L3_LOD_BANDS.forEach((band, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.tier = String(index);
    button.textContent = `${index} ${band.representation}`;
    button.addEventListener("click", () => {
      mode = "manual";
      applyTier(index);
      syncUi();
    });
    tierButtonsEl.appendChild(button);
    tierButtons.push(button);
  });

  function currentThresholds(): number[] {
    return baseThresholds.map((threshold) => threshold * thresholdMultiplier);
  }

  function showTierGeometry(tier: number): void {
    for (let i = 0; i <= K7_HOST_MAX_TIER; i += 1) {
      k7Views[i].group.visible = tier === i;
    }
    if (tier <= K7_HOST_MAX_TIER) {
      aggregateLayer.clear();
      return;
    }
    lodIndex.tier[dense] = tier;
    aggregateLayer.applyLod(makeLodResult(extId, tier, ++versionCounter), lodIndex, 0, null, LAYOUT_SEED);
  }

  function recomputeAutoTier(): number {
    const thresholds = currentThresholds();
    const screenArea = screenAreaAt(areaSide, dist);
    rawLevel = selectLODLevel(screenArea, thresholds);
    return rawLevel < 0 ? aggregateTier : clampNumber(rawLevel, 0, aggregateTier);
  }

  function applyTier(tier: number): void {
    const next = clampNumber(Math.round(tier), 0, aggregateTier);
    currentTier = next;
    showTierGeometry(next);
    renderNow();
  }

  function refreshAuto(): void {
    rawLevel = selectLODLevel(screenAreaAt(areaSide, dist), currentThresholds());
    if (mode !== "auto") return;
    const next = rawLevel < 0 ? aggregateTier : clampNumber(rawLevel, 0, aggregateTier);
    if (next !== currentTier) applyTier(next);
  }

  function updateCamera(): void {
    const pitch = (viewPitchDeg * Math.PI) / 180;
    const yaw = viewYawRad;
    const horizontal = Math.cos(pitch) * dist;
    camera.position.set(
      target.x + horizontal * Math.sin(yaw),
      target.y + Math.sin(pitch) * dist,
      target.z + horizontal * Math.cos(yaw),
    );
    if (dist > 1e-6) camera.lookAt(target);
    else camera.quaternion.identity();
    camera.updateMatrixWorld();
  }

  function renderNow(): void {
    updateCamera();
    renderer.render(scene, camera);
  }

  function updateHudText(): void {
    const band = L3_LOD_BANDS[currentTier];
    const thresholds = currentThresholds();
    const screenArea = screenAreaAt(areaSide, dist);
    const tri = bands[currentTier]?.tri ?? 0;
    hudTier.textContent = `档位：${currentTier} / ${aggregateTier}`;
    hudRep.textContent = `representation：${band.representation}`;
    hudTri.textContent = `实际三角面：${tri} / cap ${lodTierCapForFloors(spec.floors, currentTier)}`;
    hudDist.textContent = `相机距离：${dist.toFixed(1)} m`;
    hudScreen.textContent = `屏幕占比：${screenArea.toPrecision(5)}`;
    hudThreshold.textContent = `阈值（当前档）：${thresholds[currentTier].toPrecision(5)} · 全部：[${thresholds
      .map((value) => value.toPrecision(3))
      .join(", ")}]`;
    hudMode.textContent = `模式：${mode === "auto" ? "自动（滚轮切档）" : "手动（滚轮仅缩放，不改档）"}`;
    hudBuilding.textContent = `建筑：${key} · ${spec.district} · ${spec.floors} 层 · areaSide=${areaSide.toFixed(2)} · areaFactor=${areaFactor.toFixed(3)}`;
    hudNote.textContent =
      mode === "auto"
        ? "滚轮 / 滑杆缩放相机 → 按屏幕占比自动选档"
        : "手动模式：点档位按钮或上一档/下一档切档；滚轮只缩放，不改档";
    distLabel.textContent = `${dist.toFixed(1)} m`;
    slider.value = String(Math.round(dist));
    autoToggle.checked = mode === "auto";
    tierButtons.forEach((button, index) => {
      button.classList.toggle("active", index === currentTier);
    });
    buildingButtons.forEach((button) => {
      button.classList.toggle("active", button.dataset.buildingKey === key);
    });
  }

  function syncUi(): void {
    updateHudText();
    renderNow();
  }

  function setDistInternal(nextDist: number): void {
    dist = clampNumber(nextDist, DIST_MIN, DIST_MAX);
    refreshAuto();
    syncUi();
  }

  function disposeViews(views: TierView[]): void {
    for (const view of views) {
      view.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry?.dispose();
      });
      view.group.removeFromParent();
    }
  }

  function setBuildingInternal(nextKey: string): void {
    const nextSpec = specOfKey(nextKey);
    if (buildingKeyOf(nextSpec) === key) {
      syncUi();
      return;
    }
    disposeViews(k7Views);
    aggregateLayer.dispose();
    aggregateLayer.group.removeFromParent();

    spec = nextSpec;
    key = buildingKeyOf(spec);
    extId = lodExtIdOf(spec.col, spec.row);
    buildingHeight = (spec.floors + 1) * FLOOR_H;
    areaSide = computeAreaSide(buildingWidth, buildingHeight, buildingDepth);
    areaFactor = computeAreaFactor(areaSide);
    baseThresholds = thresholdsForRadius(L3_LOD_BANDS.map((band) => band.radiusM));
    target.set(spec.x, buildingHeight * 0.5, spec.z);
    ground.position.set(spec.x, 0, spec.z);
    dirLight.position.set(spec.x + 300, 600, spec.z + 200);

    k7Views = buildViews(spec);
    for (const view of k7Views) buildingRoot.add(view.group);

    aggregateLayer = new AggregateLayer(scene);
    buildingRoot.add(aggregateLayer.group);
    sectorBuilding = {
      key,
      worldCol: spec.col,
      worldRow: spec.row,
      x: spec.x,
      z: spec.z,
      floors: spec.floors,
      district: spec.district,
    };
    lodSource = {
      forEachBuilding(_sx: number, _sz: number, visit: (b: LodSectorBuilding) => void): void {
        visit(sectorBuilding);
      },
    };
    lodIndex = new L3LodIndex(lodSource);
    lodIndex.addSector(0, 0);
    dense = lodIndex.denseIndexOfExt(extId);
    if (dense < 0) throw new Error(`failed to register building candidate ${key}`);
    lodIndex.tier[dense] = aggregateTier;
    aggregateLayer.applyLod(
      makeLodResult(extId, aggregateTier, ++versionCounter),
      lodIndex,
      0,
      null,
      LAYOUT_SEED,
    );
    const aggregateTri = aggregateLayer.stats().triangles;
    aggregateLayer.clear();
    for (let i = 0; i < bands.length; i += 1) {
      bands[i].tri = i <= K7_HOST_MAX_TIER ? k7Views[i].tris : i === aggregateTier ? aggregateTri : 0;
      bands[i].triTarget = lodTierCapForFloors(spec.floors, i);
    }
    rawLevel = selectLODLevel(screenAreaAt(areaSide, dist), currentThresholds());
    if (mode === "auto") {
      currentTier = rawLevel < 0 ? aggregateTier : clampNumber(rawLevel, 0, aggregateTier);
    }
    showTierGeometry(currentTier);
    syncUi();
  }

  function setModeInternal(nextMode: LodMode): void {
    mode = nextMode;
    if (mode === "auto") refreshAuto();
    syncUi();
  }

  prevButton.addEventListener("click", () => {
    mode = "manual";
    applyTier(currentTier - 1);
    syncUi();
  });

  nextButton.addEventListener("click", () => {
    mode = "manual";
    applyTier(currentTier + 1);
    syncUi();
  });

  autoToggle.addEventListener("change", () => {
    setModeInternal(autoToggle.checked ? "auto" : "manual");
  });

  slider.addEventListener("input", () => {
    setDistInternal(Number(slider.value));
  });

  canvas.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      const factor = Math.exp(ev.deltaY * WHEEL_ZOOM_RATE);
      const next = dist * factor;
      setDistInternal(next <= 0.5 ? 0 : next);
    },
    { passive: false },
  );

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderNow();
  });

  rawLevel = selectLODLevel(screenAreaAt(areaSide, dist), currentThresholds());
  currentTier = rawLevel < 0 ? aggregateTier : clampNumber(rawLevel, 0, aggregateTier);
  showTierGeometry(currentTier);
  syncUi();
  ready = true;

  const api: LodSwitchApi = {
    state(): LodSwitchState {
      return {
        ready,
        buildingCount: 1,
        buildingKey: key,
        buildingOptions: [...BUILDING_KEYS],
        building: {
          key,
          worldCol: spec.col,
          worldRow: spec.row,
          floors: spec.floors,
          district: spec.district,
          x: spec.x,
          z: spec.z,
          width: buildingWidth,
          height: buildingHeight,
          depth: buildingDepth,
        },
        tier: currentTier,
        tierName: L3_LOD_BANDS[currentTier].representation,
        rawLevel,
        mode,
        dist,
        pitchDeg: viewPitchDeg,
        areaSide,
        areaFactor,
        screenArea: screenAreaAt(areaSide, dist),
        cameraPosition: camera.position.toArray(),
        cameraQuaternion: camera.quaternion.toArray(),
        cameraMatrixFinite: camera.matrixWorld.elements.every((v) => Number.isFinite(v)),
        thresholds: currentThresholds(),
        thresholdMultiplier,
        tri: bands[currentTier]?.tri ?? 0,
        bands,
      };
    },
    setBuilding(nextKey: string): void {
      setBuildingInternal(nextKey);
    },
    setCameraView(yawDeg: number, pitchDeg: number, nextDist: number): void {
      viewYawRad = (yawDeg * Math.PI) / 180;
      viewPitchDeg = pitchDeg;
      dist = clampNumber(nextDist, DIST_MIN, DIST_MAX);
      refreshAuto();
      syncUi();
    },
    setDist(nextDist: number): void {
      setDistInternal(nextDist);
    },
    setTier(tier: number): void {
      mode = "manual";
      applyTier(tier);
      syncUi();
    },
    prevTier(): void {
      mode = "manual";
      applyTier(currentTier - 1);
      syncUi();
    },
    nextTier(): void {
      mode = "manual";
      applyTier(currentTier + 1);
      syncUi();
    },
    setMode(nextMode: LodMode): void {
      setModeInternal(nextMode);
    },
    setThresholdMultiplierForTest(multiplier: number): void {
      thresholdMultiplier = multiplier;
      refreshAuto();
      syncUi();
    },
  };

  window.__lodSwitch = api;

  const animate = (): void => {
    renderNow();
    requestAnimationFrame(animate);
  };
  requestAnimationFrame(animate);
}

bootstrap();
