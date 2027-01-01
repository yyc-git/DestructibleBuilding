/** 统一废墟层（TASK 方案 A）：塌落楼唯一视觉 owner，全 tier 输出同族 `rubble-pieces + mound-mesh`�? *  数据�?= DestroyLedger；tier 只决定楼体盒/ host，不影响本层表示族。R9�? 档距�?LOD detail=[3,5,7]（segments=9/5/3，pieces=16/8/3，阈�?200/700m + 滞回 40m）�? *  预算截断语义：RUIN_CHUNK_BUDGET �?focus 距离分配 pieces，预算不足时单栋 pieces �?<16（`truncated` 计入 stats.truncatedRuins）；
 *  mound �?RUIN_VISIBLE_CAP × 单栋三角形上限约束（stats.moundTris/moundTrisBudget）�?*/
import * as THREE from "three";
import type { DestroyLedger } from "../core/destroyLedger";
import { resolveEntityState, takeChangedKeys } from "../core/destroyLedger";
import { getWorldData, iterateRect, parseEntityKey } from "../core/worldData";
import { windowBlockSpecAt } from "../core/l3Window";
import { L3_LOD_MAX_REACH } from "../core/lodPlan";
import {
  buildRuinDescriptor,
  buildRuinMoundGeometry,
  hashString32,
  type LedgerRubbleEntry,
  type RuinDescriptor,
  type RuinPieceDescriptor,
} from "../core/rubbleRuin";
import {
  createRubbleMaterial,
  loadRubbleGeometries,
  RUBBLE_CAPACITIES,
  RUBBLE_LIVE_LIMIT,
  rubbleGeometryThickness,
  type RubbleOptions,
} from "../gen/destroy/rubble";
import { patchMaterial } from "../gen/render/materials";

export const RUIN_VISIBLE_CAP = 2048;
export const RUIN_CHUNK_BUDGET = RUBBLE_LIVE_LIMIT;
export const RUIN_DETAIL_TIERS = [3, 5, 7];
export const RUIN_DETAIL_THRESHOLDS = [200, 700];
export const RUIN_DETAIL_HYST = 80;
export const RUIN_DETAIL_SEGMENTS = [19, 15, 12, 9, 7, 5, 4, 3];
export const RUIN_DETAIL_PIECES = [48, 32, 24, 16, 12, 8, 5, 3];
export const RUIN_DETAIL_LEVELS = RUIN_DETAIL_SEGMENTS.length;
export const RUIN_MOUND_TRI_BUDGET = RUIN_VISIBLE_CAP * RUIN_DETAIL_SEGMENTS[RUIN_DETAIL_TIERS[0]] ** 2 * 2;
export const RUIN_REACH = L3_LOD_MAX_REACH;
export const RUIN_FAMILY = "rubble-pieces+mound-mesh";

/** 废墟 3 档距�?LOD（[3,5,7]�? 双向滞回 80m；dist = 相机到废墟的水平距离（camera.position.x/z �?废墟 x/z，随缩放/旋转变化）�?*/
export function ruinDetailFor(prevDetail: number | undefined, dist: number): number {
  const tierCount = RUIN_DETAIL_TIERS.length;
  let level = prevDetail === undefined ? -1 : RUIN_DETAIL_TIERS.indexOf(prevDetail);
  if (level < 0) {
    if (dist <= RUIN_DETAIL_THRESHOLDS[0]) return RUIN_DETAIL_TIERS[0];
    for (let l = 1; l < tierCount - 1; l += 1) {
      if (dist <= RUIN_DETAIL_THRESHOLDS[l]) return RUIN_DETAIL_TIERS[l];
    }
    return RUIN_DETAIL_TIERS[tierCount - 1];
  }
  while (level < tierCount - 1 && dist > RUIN_DETAIL_THRESHOLDS[level] + RUIN_DETAIL_HYST) level += 1;
  while (level > 0 && dist <= RUIN_DETAIL_THRESHOLDS[level - 1] - RUIN_DETAIL_HYST) level -= 1;
  return RUIN_DETAIL_TIERS[level];
}

export interface RubbleLayerSyncParams {
  ledger: DestroyLedger | null;
  seed: number;
  focusX: number;
  focusZ: number;
  /** 相机世界坐标 x/z：仅用于 detail LOD 档位距离（相机→废墟水平距），不用于可见性可达圈�?*/
  cameraX: number;
  cameraZ: number;
  /** R9-R3：orbit 相机距离（相机→target，绕目标旋转/俯仰时不变，只有缩放才变）——所有废墟共用同一标量判档，旋转不切档、缩放只切一次（不再逐堆�?camera→ruin �?�?旋转/缩放闪）�?*/
  cameraDist?: number;
  force?: boolean;
}

export interface RuinInfo {
  key: string;
  visible: boolean;
  detail: number;
  family: string;
  pieces: number;
  dropped: number;
  hasMound: boolean;
}

export interface RubbleLayerStats {
  visibleRuins: number;
  chunkInstances: number;
  chunkBudget: number;
  moundTris: number;
  uploads: number;
  /** 绘制容器计数：mound 合批后为 (moundMesh 可见 ? 1 : 0) + 有实例的 piece InstancedMesh 数，不再按栋�?N 计；栋数�?`mounds`�?*/
  meshes: number;
  triangles: number;
  /** 档位统计：near=byDetail[0]（当�?3 �?detail=[3,5,7] 不产�?0 档，�?0；字段名保留兼容）�?*/
  near: number;
  /** 档位统计：mid=byDetail[1..5]�? 档中�?detail=3 / 5 计于此）�?*/
  mid: number;
  /** 档位统计：far=byDetail[6..7]�? 档中�?detail=7 计于此）�?*/
  far: number;
  /** 8 档逐档计数（下�?= detail level 0..7；当�?3 档写入下�?3/5/7）�?*/
  byDetail: number[];
  mounds: number;
  piecesByKind: Record<string, number>;
  dropped: number;
  droppedByKind: Record<string, number>;
  siteMapBound: boolean;
  capacity: number;
  moundTrisBudget: number;
  truncatedRuins: number;
  /** per-key 源 mound 几何缓存未命中构建次数（mergeMoundGeometries 调 moundGeometryOf 的 onBuild） */
  moundRebuilds: number;
  /** merged mound mesh 几何重建次数（集合或 alloc 顺序变化导致 cach key 变更） */
  moundMergedRebuilds: number;
  ruinSlotsRewritten: number;
}

interface MoundEntry {
  segments: number;
}

interface MoundGeomCache {
  segments: number;
  geometry: THREE.BufferGeometry;
}

interface AppliedRuinState {
  sig: string;
  detail: number;
  segments: number;
  pieces: RuinPieceDescriptor[];
  slots: Record<string, number[]>;
  written: number;
  dropped: number;
  droppedByKind: Record<string, number>;
}

const ZERO_INSTANCE_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

interface AllocEntry {
  d: RuinDescriptor;
  detail: number;
  segments: number;
  pieces: RuinPieceDescriptor[];
  truncated: boolean;
}

export class RubbleLayer {
  readonly group: THREE.Group;
  private readonly scene: THREE.Scene;
  private readonly siteMat: THREE.MeshLambertMaterial;
  private readonly options: RubbleOptions;
  private geometries: Record<string, any> | null = null;
  private thickness: Record<string, number> = {};
  private trisByKind: Record<string, number> = {};
  private readonly pieceMeshes = new Map<string, THREE.InstancedMesh>();
  private pieceMats: Record<string, THREE.Material> = {};
  private pieceCounts: Record<string, number> = {};
  private readonly mounds = new Map<string, MoundEntry>();
  private moundMesh: THREE.Mesh | null = null;
  private readonly infoMap = new Map<string, RuinInfo>();
  private readonly detailByKey = new Map<string, number>();
  private descriptors = new Map<string, RuinDescriptor>();
  private ledger: DestroyLedger | null = null;
  private seed = 0;
  private ledgerRevision = -1;
  private lastSig = -1;
  private lastInputSig = -1;
  private hasApplied = false;
  private descriptorsGen = 0;
  private dropped = 0;
  private truncatedRuins = 0;
  private droppedByKind: Record<string, number> = {};
  private hasSiteMap = false;
  private disposed = false;
  private uploads = 0;
  private moundRebuilds = 0;
  private moundMergedRebuilds = 0;
  private ruinSlotsRewritten = 0;
  private appliedState = new Map<string, AppliedRuinState>();
  private kindNextSlot: Record<string, number> = {};
  private moundCache = new Map<string, MoundGeomCache>();
  private moundBuildKey: string | null = null;
  private loadError: string | null = null;
  private readonly f64Scratch = new Float64Array(1);
  private readonly u32Scratch = new Uint32Array(this.f64Scratch.buffer);
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly scale = new THREE.Vector3();
  private readonly mat4 = new THREE.Matrix4();
  private readonly color = new THREE.Color();
  ready: Promise<void>;

  constructor(scene: THREE.Scene, options: RubbleOptions = {}, siteMap: THREE.Texture | null = null) {
    this.scene = scene;
    this.options = options;
    this.group = new THREE.Group();
    this.group.name = "rubble-layer";
    this.group.visible = false;
    scene.add(this.group);
    this.siteMat = new THREE.MeshLambertMaterial({
      map: siteMap ?? undefined,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    this.hasSiteMap = siteMap != null;
    patchMaterial(this.siteMat);
    this.ready = this.load().catch((err: unknown) => {
      this.loadError = err instanceof Error ? err.message : String(err);
    });
  }

  private async load(): Promise<void> {
    const geo = await loadRubbleGeometries(this.options);
    if (this.disposed) {
      for (const g of Object.values<any>(geo)) g?.dispose?.();
      return;
    }
    this.geometries = geo;
    this.thickness = {};
    this.trisByKind = {};
    for (const kind of Object.keys(RUBBLE_CAPACITIES)) {
      const g = geo[kind];
      if (!g) continue;
      this.thickness[kind] = rubbleGeometryThickness(g);
      const index = g.index;
      this.trisByKind[kind] = index
        ? index.count / 3
        : (g.attributes?.position?.count ?? 0) / 3;
    }
    this.lastSig = -1;
    this.lastInputSig = -1;
    this.hasApplied = false;
    this.descriptorsGen += 1;
  }

  infoOf(key: string): RuinInfo {
    const info = this.infoMap.get(key);
    if (info) return info;
    return { key, visible: false, detail: -1, family: "none", pieces: 0, dropped: 0, hasMound: false };
  }

  hasMoundFor(key: string): boolean {
    return this.infoMap.has(key);
  }

  sync(params: RubbleLayerSyncParams): void {
    const ledger = params.ledger;
    if (!ledger) {
      this.clear();
      return;
    }
    let needFullRebuild = false;
    if (this.ledger !== ledger || this.seed !== params.seed) {
      this.ledger = ledger;
      this.seed = params.seed;
      this.ledgerRevision = -1;
      this.descriptors.clear();
      this.detailByKey.clear();
      this.appliedState.clear();
      this.kindNextSlot = {};
      this.disposeMoundCache();
      this.lastSig = -1;
      this.lastInputSig = -1;
      this.hasApplied = false;
      this.descriptorsGen += 1;
      needFullRebuild = true;
    }
    if (ledger.revision !== this.ledgerRevision) {
      this.ledgerRevision = ledger.revision;
      if (needFullRebuild) {
        takeChangedKeys(ledger);
        this.rebuildDescriptors(ledger, params.seed);
        this.lastSig = -1;
        this.lastInputSig = -1;
        this.hasApplied = false;
      } else {
        const changes = takeChangedKeys(ledger);
        if (changes.all) {
          this.rebuildDescriptors(ledger, params.seed);
          this.lastSig = -1;
          this.lastInputSig = -1;
          this.hasApplied = false;
        } else {
          let changed = false;
          for (const key of changes.keys) {
            if (this.upsertDescriptor(ledger, params.seed, key)) changed = true;
          }
          if (changes.eventRects.length > 0) {
            const data = getWorldData(params.seed);
            const seen = new Set<string>();
            for (const rect of changes.eventRects) {
              iterateRect(data, rect, undefined, (entity) => {
                if (seen.has(entity.key)) return;
                seen.add(entity.key);
                if (this.upsertDescriptor(ledger, params.seed, entity.key)) changed = true;
              });
            }
          }
          if (changed) {
            for (const key of [...this.detailByKey.keys()]) {
              if (!this.descriptors.has(key)) this.detailByKey.delete(key);
            }
            this.descriptorsGen += 1;
          }
        }
      }
    }
    const inputSig = this.inputSigOf(params.focusX, params.focusZ, params.cameraX, params.cameraZ, params.cameraDist);
    if (!params.force && this.hasApplied && this.lastInputSig === inputSig) return;
    this.lastInputSig = inputSig;
    const candidates: Array<{ d: RuinDescriptor; dist: number; detail: number }> = [];
    for (const d of this.descriptors.values()) {
      const dx = d.x - params.focusX;
      const dz = d.z - params.focusZ;
      const dist2 = dx * dx + dz * dz;
      if (dist2 > RUIN_REACH * RUIN_REACH) continue;
      const dist = Math.sqrt(dist2);
      const camDist = typeof params.cameraDist === 'number' ? params.cameraDist : Math.hypot(d.x - params.cameraX, d.z - params.cameraZ);
      candidates.push({ d, dist, detail: this.detailFor(d.key, camDist) });
    }
    candidates.sort((a, b) => a.dist - b.dist || (a.d.key < b.d.key ? -1 : 1));
    const selected = candidates.length > RUIN_VISIBLE_CAP ? candidates.slice(0, RUIN_VISIBLE_CAP) : candidates;
    for (const c of selected) this.detailByKey.set(c.d.key, c.detail);
    const alloc: AllocEntry[] = [];
    let budgetLeft = RUIN_CHUNK_BUDGET;
    let remaining = selected.length;
    let h = 2166136261;
    for (const c of selected) {
      remaining -= 1;
      const total = c.d.pieces.length;
      const desired = Math.min(RUIN_DETAIL_PIECES[c.detail] ?? 1, total);
      const take = Math.max(1, Math.min(desired, budgetLeft - remaining));
      budgetLeft -= take;
      // R9-R3：换档不�?mound 形状——mound 段数恒用最细档（detail 只改 pieces 数量 16/8/3），彻底消除“同一堆两坨脸�?
      const segments = RUIN_DETAIL_SEGMENTS[RUIN_DETAIL_TIERS[0]];
      alloc.push({ d: c.d, detail: c.detail, segments, pieces: pickRuinPieces(c.d.pieces, take), truncated: take < desired });
      h = Math.imul(h ^ hashString32(c.d.key), 16777619);
      h = Math.imul(h ^ c.detail, 16777619);
      h = Math.imul(h ^ take, 16777619);
      h = Math.imul(h ^ segments, 16777619);
      h = Math.imul(h ^ hashString32(c.d.sig), 16777619);
    }
    h = Math.imul(h ^ alloc.length, 16777619);
    if (this.hasApplied && this.lastSig === h) return;
    this.lastSig = h;
    this.apply(alloc);
    this.hasApplied = true;
  }

  private inputSigOf(focusX: number, focusZ: number, cameraX: number, cameraZ: number, cameraDist?: number): number {
    let h = 2166136261;
    const mix = (v: number): void => {
      this.f64Scratch[0] = v;
      h = Math.imul(h ^ (this.u32Scratch[0] ?? 0), 16777619);
      h = Math.imul(h ^ (this.u32Scratch[1] ?? 0), 16777619);
    };
    mix(focusX);
    mix(focusZ);
    mix(cameraX);
    mix(cameraZ);
    if (typeof cameraDist === 'number') mix(cameraDist);
    mix(this.descriptorsGen);
    return h >>> 0;
  }

  private detailFor(key: string, dist: number): number {
    return ruinDetailFor(this.detailByKey.get(key), dist);
  }

  private buildDescriptorFor(ledger: DestroyLedger, seed: number, key: string): RuinDescriptor | null {
    const state = resolveEntityState(ledger, seed, key);
    if (!state || state.collapsed !== true) return null;
    const parsed = parseEntityKey(key);
    if (!parsed) return null;
    const spec = windowBlockSpecAt(seed, parsed.worldCol, parsed.worldRow);
    if (!spec) return null;
    const entry: LedgerRubbleEntry = {
      deadParts: state.deadParts,
      pendingFloors: state.pendingFloors,
      partDamage: state.partDamage,
      failed: state.failed,
      lost: state.lost,
      collapsed: true,
      hp: state.hp,
    };
    return buildRuinDescriptor(key, entry, spec, this.thickness);
  }

  private upsertDescriptor(ledger: DestroyLedger, seed: number, key: string): boolean {
    const d = this.buildDescriptorFor(ledger, seed, key);
    if (!d) {
      return this.descriptors.delete(key);
    }
    const prev = this.descriptors.get(key);
    if (prev && prev.sig === d.sig) return false;
    this.descriptors.set(key, d);
    return true;
  }

  private rebuildDescriptors(ledger: DestroyLedger, seed: number): void {
    const next = new Map<string, RuinDescriptor>();
    const consider = (key: string): void => {
      if (next.has(key)) return;
      const d = this.buildDescriptorFor(ledger, seed, key);
      if (d) next.set(key, d);
    };
    for (const key of ledger.entries.keys()) consider(key);
    if (ledger.events.length > 0) {
      const data = getWorldData(seed);
      for (const ev of ledger.events) {
        const rect = { minX: ev.minX, minZ: ev.minZ, maxX: ev.maxX, maxZ: ev.maxZ };
        iterateRect(data, rect, undefined, (entity) => consider(entity.key));
      }
    }
    for (const key of this.detailByKey.keys()) {
      if (!next.has(key)) this.detailByKey.delete(key);
    }
    this.descriptors = next;
    this.descriptorsGen += 1;
    this.lastSig = -1;
  }

  private sameKindShape(prev: AppliedRuinState, pieces: RuinPieceDescriptor[]): boolean {
    const counts: Record<string, number> = {};
    for (const p of pieces) counts[p.kind] = (counts[p.kind] ?? 0) + 1;
    for (const [kind, slots] of Object.entries(prev.slots)) {
      if ((counts[kind] ?? 0) !== slots.length) return false;
      delete counts[kind];
    }
    for (const v of Object.values(counts)) if (v > 0) return false;
    return true;
  }

  private needsFullApply(alloc: AllocEntry[]): boolean {
    const want = new Map<string, AllocEntry>();
    for (const a of alloc) want.set(a.d.key, a);
    for (const [key, prev] of this.appliedState) {
      const a = want.get(key);
      if (!a) return true;
      if (a.detail !== prev.detail || a.segments !== prev.segments || a.pieces.length !== prev.pieces.length) return true;
      if (a.d.sig !== prev.sig && !this.sameKindShape(prev, a.pieces)) return true;
    }
    return false;
  }

  private writePiece(mesh: THREE.InstancedMesh, idx: number, p: RuinPieceDescriptor): void {
    this.euler.set(p.rx, p.ry, p.rz, "YXZ");
    this.quat.setFromEuler(this.euler);
    this.pos.set(p.x, p.y, p.z);
    this.scale.set(p.sx, p.sy, p.sz);
    this.mat4.compose(this.pos, this.quat, this.scale);
    mesh.setMatrixAt(idx, this.mat4);
    this.color.setRGB(p.color[0], p.color[1], p.color[2]);
    mesh.setColorAt(idx, this.color);
  }

  private uploadSlots(mesh: THREE.InstancedMesh, slots: Set<number> | null): void {
    const matrix = mesh.instanceMatrix as unknown as {
      clearUpdateRanges?: () => void;
      addUpdateRange?: (start: number, count: number) => void;
      needsUpdate: boolean;
    };
    const color = mesh.instanceColor as unknown as {
      clearUpdateRanges?: () => void;
      addUpdateRange?: (start: number, count: number) => void;
      needsUpdate: boolean;
    } | null;
    if (slots === null) {
      const count = mesh.count;
      matrix.clearUpdateRanges?.();
      matrix.addUpdateRange?.(0, count * 16);
      matrix.needsUpdate = true;
      if (color) {
        color.clearUpdateRanges?.();
        color.addUpdateRange?.(0, count * 3);
        color.needsUpdate = true;
      }
      return;
    }
    if (slots.size === 0) return;
    const sorted = [...slots].sort((a, b) => a - b);
    const runs: Array<[number, number]> = [];
    for (const s of sorted) {
      const last = runs[runs.length - 1];
      if (last && last[0] + last[1] === s) last[1] += 1;
      else runs.push([s, 1]);
    }
    matrix.clearUpdateRanges?.();
    for (const [start, len] of runs) matrix.addUpdateRange?.(start * 16, len * 16);
    matrix.needsUpdate = true;
    if (color) {
      color.clearUpdateRanges?.();
      for (const [start, len] of runs) color.addUpdateRange?.(start * 3, len * 3);
      color.needsUpdate = true;
    }
  }

  private finalizeApply(
    alloc: AllocEntry[],
    counts: Record<string, number>,
    changedSlots: Map<string, Set<number>> | null,
    dropped: number,
    droppedByKind: Record<string, number>,
  ): void {
    this.dropped = dropped;
    this.droppedByKind = droppedByKind;
    let uploaded = !this.hasApplied;
    for (const [kind, mesh] of this.pieceMeshes) {
      const count = counts[kind] ?? 0;
      if ((mesh.count ?? 0) !== count) uploaded = true;
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) {
        const slots = changedSlots ? changedSlots.get(kind) : null;
        if (!changedSlots || (slots && slots.size > 0)) {
          this.uploadSlots(mesh, changedSlots ? (slots ?? null) : null);
          uploaded = true;
        }
      }
    }
    this.pieceCounts = counts;
    this.mounds.clear();
    for (const a of alloc) this.mounds.set(a.d.key, { segments: a.segments });
    this.rebuildMounds(alloc);
    const nextInfo = new Map<string, RuinInfo>();
    for (const a of alloc) {
      const st = this.appliedState.get(a.d.key);
      nextInfo.set(a.d.key, {
        key: a.d.key,
        visible: true,
        detail: a.detail,
        family: RUIN_FAMILY,
        pieces: st?.written ?? 0,
        dropped: st?.dropped ?? 0,
        hasMound: this.mounds.has(a.d.key),
      });
    }
    this.infoMap.clear();
    for (const [k, v] of nextInfo) this.infoMap.set(k, v);
    this.group.visible = alloc.length > 0;
    if (uploaded) this.uploads += 1;
  }

  private apply(alloc: AllocEntry[]): void {
    if (this.needsFullApply(alloc)) this.applyFull(alloc);
    else this.applyIncremental(alloc);
  }

  private applyFull(alloc: AllocEntry[]): void {
    this.truncatedRuins = alloc.filter((a) => a.truncated).length;
    this.appliedState.clear();
    this.kindNextSlot = {};
    const counts: Record<string, number> = {};
    let dropped = 0;
    const droppedByKind: Record<string, number> = {};
    for (const a of alloc) {
      const slots: Record<string, number[]> = {};
      let written = 0;
      let keyDropped = 0;
      const keyDroppedByKind: Record<string, number> = {};
      for (const p of a.pieces) {
        const mesh = this.pieceMeshFor(p.kind);
        if (!mesh) {
          dropped += 1;
          keyDropped += 1;
          droppedByKind[p.kind] = (droppedByKind[p.kind] ?? 0) + 1;
          keyDroppedByKind[p.kind] = (keyDroppedByKind[p.kind] ?? 0) + 1;
          continue;
        }
        const idx = counts[p.kind] ?? 0;
        if (idx >= mesh.instanceMatrix.count) {
          dropped += 1;
          keyDropped += 1;
          droppedByKind[p.kind] = (droppedByKind[p.kind] ?? 0) + 1;
          keyDroppedByKind[p.kind] = (keyDroppedByKind[p.kind] ?? 0) + 1;
          continue;
        }
        this.writePiece(mesh, idx, p);
        this.ruinSlotsRewritten += 1;
        counts[p.kind] = idx + 1;
        const ks = slots[p.kind];
        if (ks) ks.push(idx);
        else slots[p.kind] = [idx];
        written += 1;
      }
      this.appliedState.set(a.d.key, {
        sig: a.d.sig,
        detail: a.detail,
        segments: a.segments,
        pieces: a.pieces,
        slots,
        written,
        dropped: keyDropped,
        droppedByKind: keyDroppedByKind,
      });
    }
    this.kindNextSlot = { ...counts };
    this.finalizeApply(alloc, counts, null, dropped, droppedByKind);
  }

  private applyIncremental(alloc: AllocEntry[]): void {
    this.truncatedRuins = alloc.filter((a) => a.truncated).length;
    const changedSlots = new Map<string, Set<number>>();
    const markSlot = (kind: string, slot: number): void => {
      let set = changedSlots.get(kind);
      if (!set) {
        set = new Set<number>();
        changedSlots.set(kind, set);
      }
      set.add(slot);
    };
    for (const a of alloc) {
      const prev = this.appliedState.get(a.d.key);
      if (prev && prev.sig === a.d.sig) continue;
      if (prev) {
        const piecesByKind: Record<string, RuinPieceDescriptor[]> = {};
        for (const p of a.pieces) {
          const list = piecesByKind[p.kind];
          if (list) list.push(p);
          else piecesByKind[p.kind] = [p];
        }
        let written = 0;
        const keyDroppedByKind: Record<string, number> = {};
        let keyDropped = 0;
        for (const [kind, slots] of Object.entries(prev.slots)) {
          const mesh = this.pieceMeshes.get(kind);
          const list = piecesByKind[kind] ?? [];
          if (!mesh) {
            keyDropped += list.length;
            keyDroppedByKind[kind] = (keyDroppedByKind[kind] ?? 0) + list.length;
            continue;
          }
          for (let i = 0; i < slots.length && i < list.length; i += 1) {
            this.writePiece(mesh, slots[i], list[i]);
            markSlot(kind, slots[i]);
            this.ruinSlotsRewritten += 1;
            written += 1;
          }
        }
        prev.sig = a.d.sig;
        prev.detail = a.detail;
        prev.segments = a.segments;
        prev.pieces = a.pieces;
        prev.written = written;
        prev.dropped = keyDropped;
        prev.droppedByKind = keyDroppedByKind;
        continue;
      }
      const slots: Record<string, number[]> = {};
      let written = 0;
      let keyDropped = 0;
      const keyDroppedByKind: Record<string, number> = {};
      for (const p of a.pieces) {
        const mesh = this.pieceMeshFor(p.kind);
        if (!mesh) {
          keyDropped += 1;
          keyDroppedByKind[p.kind] = (keyDroppedByKind[p.kind] ?? 0) + 1;
          continue;
        }
        const slot = this.kindNextSlot[p.kind] ?? 0;
        if (slot >= mesh.instanceMatrix.count) {
          keyDropped += 1;
          keyDroppedByKind[p.kind] = (keyDroppedByKind[p.kind] ?? 0) + 1;
          continue;
        }
        this.writePiece(mesh, slot, p);
        markSlot(p.kind, slot);
        this.kindNextSlot[p.kind] = slot + 1;
        this.ruinSlotsRewritten += 1;
        const ks = slots[p.kind];
        if (ks) ks.push(slot);
        else slots[p.kind] = [slot];
        written += 1;
      }
      this.appliedState.set(a.d.key, {
        sig: a.d.sig,
        detail: a.detail,
        segments: a.segments,
        pieces: a.pieces,
        slots,
        written,
        dropped: keyDropped,
        droppedByKind: keyDroppedByKind,
      });
    }
    let totalDropped = 0;
    const totalDroppedByKind: Record<string, number> = {};
    for (const a of alloc) {
      const st = this.appliedState.get(a.d.key);
      if (!st) continue;
      totalDropped += st.dropped;
      for (const [kind, v] of Object.entries(st.droppedByKind)) {
        totalDroppedByKind[kind] = (totalDroppedByKind[kind] ?? 0) + v;
      }
    }
    this.finalizeApply(alloc, { ...this.kindNextSlot }, changedSlots, totalDropped, totalDroppedByKind);
  }

  private rebuildMounds(alloc: AllocEntry[]): void {
    const parts: string[] = [];
    for (const a of alloc) parts.push(`${a.d.key}:${a.segments}:${a.d.x}:${a.d.z}:${a.d.spec.localX}:${a.d.spec.localZ}`);
    // 顺序敏感：多废墟合并几何按 alloc 顺序烘焙顶点，顺序交换会改变逐 key 切片可观察性。
    // r8 scanMound 逐 key 切片的契约要求 key 集合与 alloc 顺序均稳定；单废墟不受顺序影响。
    const moundKey = `${alloc.length}|${parts.join(";")}`;
    if (this.moundMesh && this.moundBuildKey === moundKey) return;
    if (this.moundMesh) {
      this.moundMesh.geometry.dispose();
      this.moundMesh.visible = false;
    }
    if (alloc.length === 0) {
      this.moundBuildKey = null;
      return;
    }
    this.moundBuildKey = moundKey;
    this.moundMergedRebuilds += 1;
    const single = alloc.length === 1;
    const geometry = mergeMoundGeometries(alloc, !single, this.moundCache, () => {
      this.moundRebuilds += 1;
    });
    if (!this.moundMesh) {
      const mesh = new THREE.Mesh(geometry, this.siteMat);
      mesh.userData.rubbleFamily = "mound";
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.group.add(mesh);
      this.moundMesh = mesh;
    } else {
      this.moundMesh.geometry = geometry;
      this.moundMesh.visible = true;
    }
    const mesh = this.moundMesh;
    if (single) {
      mesh.position.set(alloc[0].d.x, 0, alloc[0].d.z);
      mesh.name = "ruin-mound";
      mesh.userData.ruinKey = alloc[0].d.key;
    } else {
      mesh.position.set(0, 0, 0);
      mesh.name = "ruin-mounds";
      delete mesh.userData.ruinKey;
    }
  }

  private disposeMoundCache(): void {
    for (const entry of this.moundCache.values()) entry.geometry.dispose();
    this.moundCache.clear();
    this.moundBuildKey = null;
  }

  collectWarmupMeshMaterials(): THREE.Material[] {
    return [this.siteMat];
  }

  warmupShow(): () => void {
    const group = this.group;
    const prevGroupVisible = group.visible;
    const prevGroupY = group.position.y;
    const prev = new Map<THREE.InstancedMesh, { count: number; visible: boolean }>();
    const identity = new THREE.Matrix4();
    for (const mesh of this.pieceMeshes.values()) {
      prev.set(mesh, { count: mesh.count, visible: mesh.visible });
      mesh.count = 1;
      mesh.visible = true;
      mesh.setMatrixAt(0, identity);
      mesh.instanceMatrix.needsUpdate = true;
    }
    const geos = this.geometries ? Object.values(this.geometries as Record<string, THREE.BufferGeometry>) : [];
    const geo = geos.length > 0 ? geos[0] : undefined;
    let tempMound: THREE.Mesh | null = null;
    if (geo) {
      tempMound = new THREE.Mesh(geo, this.siteMat);
      tempMound.frustumCulled = false;
      tempMound.visible = true;
      group.add(tempMound);
    }
    group.position.y = prevGroupY - 10000;
    group.visible = true;
    return () => {
      if (tempMound) group.remove(tempMound);
      for (const [mesh, prevState] of prev) {
        mesh.count = prevState.count;
        mesh.visible = prevState.visible;
      }
      group.position.y = prevGroupY;
      group.visible = prevGroupVisible;
    };
  }

  collectWarmupMaterials(): THREE.Material[] {
    const mats: THREE.Material[] = [];
    const seen = new Set<THREE.Material>();
    const add = (mat: any) => {
      if (!mat || seen.has(mat)) return;
      seen.add(mat);
      mats.push(mat);
    };
    add(this.siteMat);
    for (const kind of Object.keys(RUBBLE_CAPACITIES)) {
      const mesh = this.pieceMeshFor(kind);
      if (mesh) add(mesh.material);
    }
    return mats;
  }

  private pieceMeshFor(kind: string): THREE.InstancedMesh | null {
    const existing = this.pieceMeshes.get(kind);
    if (existing) return existing;
    const geo = this.geometries?.[kind];
    if (!geo) return null;
    const capacity = Math.min(RUBBLE_CAPACITIES[kind] ?? 0, RUIN_CHUNK_BUDGET);
    if (capacity <= 0) return null;
    const mat = createRubbleMaterial(kind, geo);
    this.pieceMats[kind] = mat;
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.name = "ruin-pieces-" + kind;
    mesh.userData.rubbleFamily = "pieces";
    mesh.userData.ruinKind = kind;
    mesh.frustumCulled = false;
    // branch-justification: ①三类碎块材质里只有 glass/chip 是透明/薄片，原版路径对它们不投影；②RUBBLE_CAPACITIES 是数据表但无可配置的「投影能力」字段，新增字段需同步 gen 侧两张表（超本单范围），故此处按既有 kind 表值判断，与旧 host 行为对齐�?    mesh.castShadow = kind !== "glass" && kind !== "chip";
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    mesh.visible = false;
    this.group.add(mesh);
    this.pieceMeshes.set(kind, mesh);
    return mesh;
  }

  clear(): void {
    if (this.moundMesh) {
      this.moundMesh.removeFromParent();
      this.moundMesh.geometry.dispose();
      this.moundMesh = null;
    }
    this.mounds.clear();
    for (const mesh of this.pieceMeshes.values()) {
      mesh.count = 0;
      mesh.visible = false;
    }
    this.pieceCounts = {};
    this.infoMap.clear();
    this.descriptors.clear();
    this.detailByKey.clear();
    this.appliedState.clear();
    this.kindNextSlot = {};
    this.disposeMoundCache();
    this.ledger = null;
    this.ledgerRevision = -1;
    this.lastSig = -1;
    this.lastInputSig = -1;
    this.hasApplied = false;
    this.descriptorsGen += 1;
    this.dropped = 0;
    this.droppedByKind = {};
    this.truncatedRuins = 0;
    this.group.visible = false;
  }

  stats(): RubbleLayerStats {
    const byDetail = new Array<number>(RUIN_DETAIL_LEVELS).fill(0);
    for (const info of this.infoMap.values()) {
      if (info.detail >= 0 && info.detail < RUIN_DETAIL_LEVELS) byDetail[info.detail] += 1;
    }
    const near = byDetail[0];
    let mid = 0;
    for (let level = 1; level <= 5; level += 1) mid += byDetail[level];
    let far = 0;
    for (let level = 6; level < RUIN_DETAIL_LEVELS; level += 1) far += byDetail[level];
    let chunkInstances = 0;
    let pieceTris = 0;
    let meshes = this.moundMesh && this.moundMesh.visible ? 1 : 0;
    for (const [kind, mesh] of this.pieceMeshes) {
      const count = mesh.count;
      if (count > 0) {
        chunkInstances += count;
        pieceTris += count * (this.trisByKind[kind] ?? 0);
        meshes += 1;
      }
    }
    let moundTris = 0;
    for (const m of this.mounds.values()) moundTris += m.segments * m.segments * 2;
    return {
      visibleRuins: this.infoMap.size,
      chunkInstances,
      chunkBudget: RUIN_CHUNK_BUDGET,
      moundTris,
      uploads: this.uploads,
      meshes,
      triangles: moundTris + pieceTris,
      near,
      mid,
      far,
      byDetail,
      mounds: this.mounds.size,
      piecesByKind: { ...this.pieceCounts },
      dropped: this.dropped,
      droppedByKind: { ...this.droppedByKind },
      siteMapBound: this.hasSiteMap,
      capacity: RUIN_VISIBLE_CAP,
      moundTrisBudget: RUIN_MOUND_TRI_BUDGET,
      truncatedRuins: this.truncatedRuins,
      moundRebuilds: this.moundRebuilds,
      moundMergedRebuilds: this.moundMergedRebuilds,
      ruinSlotsRewritten: this.ruinSlotsRewritten,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.scene.remove(this.group);
    for (const mesh of this.pieceMeshes.values()) mesh.dispose();
    this.pieceMeshes.clear();
    for (const mat of Object.values(this.pieceMats)) mat.dispose();
    this.pieceMats = {};
    if (this.geometries) {
      for (const geo of Object.values<any>(this.geometries)) geo?.dispose?.();
      this.geometries = null;
    }
    this.siteMat.dispose();
  }
}

function moundGeometryOf(
  cache: Map<string, MoundGeomCache>,
  a: AllocEntry,
  onBuild?: () => void,
): THREE.BufferGeometry {
  const existing = cache.get(a.d.key);
  if (existing && existing.segments === a.segments) return existing.geometry;
  if (existing) existing.geometry.dispose();
  const geometry = buildRuinMoundGeometry(a.d.spec, a.segments);
  cache.set(a.d.key, { segments: a.segments, geometry });
  onBuild?.();
  return geometry;
}

function mergeMoundGeometries(
  alloc: AllocEntry[],
  bakeTranslation: boolean,
  cache: Map<string, MoundGeomCache>,
  onBuild?: () => void,
): THREE.BufferGeometry {
  const parts: Array<{ geometry: THREE.BufferGeometry; x: number; z: number }> = [];
  let vertexCount = 0;
  let indexCount = 0;
  for (const a of alloc) {
    const geometry = moundGeometryOf(cache, a, onBuild);
    parts.push({ geometry, x: bakeTranslation ? a.d.x : 0, z: bakeTranslation ? a.d.z : 0 });
    const pos = geometry.getAttribute("position");
    vertexCount += pos.count;
    indexCount += geometry.index ? geometry.index.count : pos.count;
  }
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(vertexCount * 3);
  const indices = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  let vOff = 0;
  let iOff = 0;
  for (const part of parts) {
    const geometry = part.geometry;
    const pos = geometry.getAttribute("position");
    const nor = geometry.getAttribute("normal");
    const uv = geometry.getAttribute("uv");
    const col = geometry.getAttribute("color");
    for (let i = 0; i < pos.count; i += 1) {
      const v = vOff + i;
      positions[v * 3] = pos.getX(i) + part.x;
      positions[v * 3 + 1] = pos.getY(i);
      positions[v * 3 + 2] = pos.getZ(i) + part.z;
      if (nor) {
        normals[v * 3] = nor.getX(i);
        normals[v * 3 + 1] = nor.getY(i);
        normals[v * 3 + 2] = nor.getZ(i);
      }
      if (uv) {
        uvs[v * 2] = uv.getX(i);
        uvs[v * 2 + 1] = uv.getY(i);
      }
      if (col) {
        colors[v * 3] = col.getX(i);
        colors[v * 3 + 1] = col.getY(i);
        colors[v * 3 + 2] = col.getZ(i);
      }
    }
    if (geometry.index) {
      for (let k = 0; k < geometry.index.count; k += 1) indices[iOff + k] = geometry.index.getX(k) + vOff;
      iOff += geometry.index.count;
    } else {
      for (let k = 0; k < pos.count; k += 1) indices[iOff + k] = vOff + k;
      iOff += pos.count;
    }
    vOff += pos.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  merged.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

export function pickRuinPieces(pieces: RuinPieceDescriptor[], take: number): RuinPieceDescriptor[] {
  return pieces.slice(0, Math.max(0, Math.min(take, pieces.length)));
}
