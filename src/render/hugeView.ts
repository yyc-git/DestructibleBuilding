import * as THREE from "three";
import { W1, rn } from "../gen/foot";
import type { MmdAsset } from "../mmd/mmdAsset";
import { hugeAabbOf, type HugeAabb } from "../core/footstep";
import { createShoeState, resolveShoeShape } from "../core/shoeShape";
import type { ShoeShapeLike } from "../types/arena";
import { createSkillState, SPRING_JOINT_COUNT, type SkillState } from "../ik";
import {
  buildRig,
  poseRig,
  resetRigPlantYaw,
  type MmdRig,
  type PoseFrameResult,
} from "../ik-glue/baixi-rig";

export interface FootWorld {
  x: number;
  y: number;
  z: number;
  plantYaw: number;
}

function firstSkinnedMesh(root: THREE.Object3D): THREE.SkinnedMesh {
  if ((root as THREE.SkinnedMesh).isSkinnedMesh) return root as THREE.SkinnedMesh;
  let found: THREE.SkinnedMesh | null = null;
  root.traverse((obj) => {
    if (!found && (obj as THREE.SkinnedMesh).isSkinnedMesh) found = obj as THREE.SkinnedMesh;
  });
  if (!found) throw new Error("mmd: no SkinnedMesh for IK rig");
  return found;
}

export type HugeAnimName = "idle" | "walk" | "stomp" | "charge" | "jump";

export class HugeView {
  readonly root: THREE.Group;
  readonly rig: MmdRig;
  private readonly asset: MmdAsset;
  private readonly scene: THREE.Scene;
  x = 0;
  z = 0;
  yaw = 0;
  h = 44;
  lastFoot = 0;
  steps = 0;
  lastState: SkillState | null = null;
  lastPose: PoseFrameResult | null = null;
  private anim: HugeAnimName = "idle";
  private readonly v = new THREE.Vector3();
  lastShoeShape: ShoeShapeLike | null = null;
  shoeFallbackReason: string | null = null;

  constructor(scene: THREE.Scene, asset: MmdAsset, h: number) {
    this.scene = scene;
    this.asset = asset;
    this.h = h;
    this.rig = buildRig(firstSkinnedMesh(asset.mesh));
    this.root = this.rig.root;
    this.root.scale.setScalar(h);
    this.root.position.set(0, 0, 0);
    this.root.rotation.y = 0;
    this.root.visible = true;
    this.root.traverse((obj) => {
      const anyObj = obj as { frustumCulled?: boolean; visible?: boolean };
      anyObj.frustumCulled = false;
      if (typeof anyObj.visible === "boolean") anyObj.visible = true;
    });
    this.scene.add(this.root);
    resetRigPlantYaw(this.rig, -Math.PI);
    const initial = createSkillState({
      h,
      yaw: -Math.PI,
      worldBoundary: 49152,
      walkSpeedFactor: 1,
    });
    this.lastState = initial;
    this.lastPose = poseRig(this.rig, initial, 1 / 60);
    this.x = 0;
    this.z = 0;
    this.yaw = 0;
  }

  private syncSkeleton(): void {
    const sk = this.asset.mesh as { skeleton?: { update?: () => void } };
    sk.skeleton?.update?.();
    this.root.updateMatrixWorld(true);
  }

  get walkDuration(): number {
    return 1.6;
  }

  get shoeSource(): "gen-Dp" | "fallback-sample" {
    return this.asset.shoeSource;
  }

  get soleShapes(): unknown {
    return this.asset.soleShapes;
  }

  get shoeDebug(): Record<string, unknown> {
    return this.asset.shoeDebug;
  }

  get localBox(): MmdAsset["localBox"] {
    return this.asset.localBox;
  }

  springMeta(): {
    enabled: boolean;
    matchedCount: number;
    jointCount: number;
    missingCount: number;
    springMissingBones: string[];
    ticks: number;
    // 单子步（poseRig 一次 applySpring）耗时；每渲染帧至多 ~4 子步（见 baixi-rig.ts springTickMs）
    tickMs: number;
    writeBacks: number;
    totalWrites: number;
    maxAngle: number;
  } {
    const missing = this.rig.springMissingBones;
    return {
      enabled: missing.length === 0,
      matchedCount: this.rig.springMatchedJointCount,
      jointCount: SPRING_JOINT_COUNT,
      missingCount: missing.length,
      springMissingBones: missing.slice(),
      ticks: this.rig.spring.metrics.ticks,
      tickMs: this.rig.springTickMs,
      writeBacks: this.rig.spring.metrics.writeBacks,
      totalWrites: this.rig.spring.metrics.totalWrites,
      maxAngle: this.rig.spring.maxAngle,
    };
  }

  get idleTime(): number {
    return this.lastState?.time ?? 0;
  }

  get walkTime(): number {
    return this.lastState?.time ?? 0;
  }

  get idleTimeScale(): number {
    return 1;
  }

  get walkTimeScale(): number {
    return 1;
  }

  get mixerTimeScale(): number {
    return 1;
  }

  setHeight(h: number): void {
    this.h = h;
    this.root.scale.setScalar(h);
    this.root.updateMatrixWorld(true);
  }

  setSpeedScale(_scale: number): void {}

  setPosition(x: number, z: number): void {
    this.x = x;
    this.z = z;
    this.root.position.set(x, 0, z);
    this.root.updateMatrixWorld(true);
  }

  setYaw(yaw: number): void {
    this.yaw = yaw;
    this.root.rotation.y = yaw;
  }

  resetPlantYaw(stateYaw: number): void {
    resetRigPlantYaw(this.rig, stateYaw);
  }

  poseState(state: SkillState, dt: number): PoseFrameResult {
    this.lastState = state;
    this.h = state.h;
    this.x = state.p.x;
    this.z = state.p.z;
    this.yaw = state.yaw + Math.PI;
    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = state.yaw + Math.PI;
    this.root.scale.setScalar(state.h);
    this.lastPose = poseRig(this.rig, state, dt);
    this.syncSkeleton();
    if (state.action) this.anim = state.action.type;
    else if (state.gait !== null && state.gait.amount > 1e-6) this.anim = "walk";
    else this.anim = "idle";
    return this.lastPose;
  }

  footWorld(foot: number): FootWorld {
    const idx = foot % 2;
    if (this.lastPose) {
      const leg = this.lastPose.legs[idx];
      if (leg) {
        return {
          x: leg.footWorld[0],
          y: leg.footWorld[1],
          z: leg.footWorld[2],
          plantYaw: leg.plantYaw,
        };
      }
    }
    this.root.updateMatrixWorld(true);
    const bones = this.asset.footBones;
    if (bones) {
      const bone = bones[idx];
      bone.getWorldPosition(this.v);
      return { x: this.v.x, y: 0, z: this.v.z, plantYaw: this.yaw };
    }
    return { x: this.x, y: 0, z: this.z, plantYaw: this.yaw };
  }

  computeShoeShape(foot: number): ShoeShapeLike | null {
    const idx = foot % 2;
    const footYaws: [number, number] = [this.yaw, this.yaw];
    const f0 = this.footWorld(0);
    const f1 = this.footWorld(1);
    footYaws[0] = f0.plantYaw;
    footYaws[1] = f1.plantYaw;
    const { g, actorLike } = createShoeState(this.h, this.yaw, idx, this.asset.soleShapes, footYaws);
    const sole = this.asset.soleShapes[idx];
    const res = resolveShoeShape(
      (g, actor) => W1(g as any, actor as any),
      (g, foot) => rn(g as any, foot),
      g,
      actorLike,
      idx,
      sole,
      this.yaw,
    );
    this.shoeFallbackReason = res.fellBack ? res.error ?? "vendor-rn fallback" : null;
    this.lastShoeShape = res.shape;
    return res.shape;
  }

  hugeAabb(): HugeAabb {
    return hugeAabbOf(this.x, this.z, this.h, this.asset.localBox, this.asset.normalizedHeight || 1);
  }

  footY(): number {
    return this.footWorld(0).y;
  }

  animName(): HugeAnimName {
    return this.anim;
  }

  dispose(): void {
    this.scene.remove(this.root);
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      const matList = Array.isArray(mat) ? mat : mat ? [mat] : [];
      for (const m of matList) {
        if (!m) continue;
        materials.add(m);
        const record = m as unknown as Record<string, unknown>;
        for (const value of Object.values(record)) {
          const maybeTex = value as { isTexture?: boolean } | null;
          if (value && maybeTex && maybeTex.isTexture) textures.add(value as THREE.Texture);
        }
      }
    });
    for (const tex of textures) tex.dispose();
    for (const mat of materials) mat.dispose();
    for (const geo of geometries) geo.dispose();
  }
}
