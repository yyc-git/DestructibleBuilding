import * as THREE from "three";
import { loadCharacter } from "../src/mmd/mmdAsset";
import { HugeView } from "../src/render/hugeView";
import {
  beginWalkHold,
  createPlayerState,
  createSkillState,
  tickPlayer,
  type PlayerState,
  type SkillState,
} from "../src/ik";

interface ParsedIkLink {
  index: number;
}

interface ParsedIk {
  target: number;
  effector: number;
  links: ParsedIkLink[];
}

interface MmdGeometryUserData {
  MMD?: { iks?: ParsedIk[] };
}

interface P0Result {
  ok: boolean;
  error?: string;
  driver?: string;
  ikSummary?: Array<{ target: string; effector: string; links: string[] }>;
  coreBones?: string[];
  missingBones?: string[];
  boneNames?: string[];
  blinkAvailable?: boolean;
  clips?: number;
  vmdRequests?: string[];
  legTracks?: string[];
  boneMotion?: Array<{ name: string; motion: number }>;
  targetMotion?: number;
  drivenMotion?: number;
  legResidualMax?: number;
  legResidualIdleMax?: number;
  legResidualScaledMax?: number;
  residualSource?: string;
  scaledHeight?: number;
  frames?: number;
  boneCount?: number;
}

declare global {
  interface Window {
    __p0?: P0Result;
  }
}

const CORE_BONES = [
  "下半身",
  "上半身",
  "首",
  "頭",
  "左足",
  "右足",
  "左ひざ",
  "右ひざ",
  "左足首",
  "右足首",
  "腰キャンセル左",
  "腰キャンセル右",
  "上半身2",
  "左肩",
  "右肩",
  "左腕",
  "右腕",
  "左ひじ",
  "右ひじ",
  "左手首",
  "右手首",
];

function maxMotion(points: THREE.Vector3[]): number {
  let max = 0;
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const d = points[i].distanceTo(points[j]);
      if (d > max) max = d;
    }
  }
  return max;
}

function beginWalkState(h: number, boundary: number): SkillState {
  const base = createSkillState({
    h,
    yaw: -Math.PI,
    worldBoundary: boundary,
    walkSpeedFactor: 0.32,
  });
  return beginWalkHold(base, { direction: { x: 0, z: -1 } });
}

function worldPos(obj: THREE.Object3D): THREE.Vector3 {
  const out = new THREE.Vector3();
  obj.getWorldPosition(out);
  return out;
}

function collectObservedAnimations(
  view: HugeView,
  asset: Awaited<ReturnType<typeof loadCharacter>>,
): THREE.AnimationClip[] {
  const sources = [
    view as unknown as { animations?: THREE.AnimationClip[] },
    asset as unknown as { animations?: THREE.AnimationClip[] },
    asset.root as unknown as { animations?: THREE.AnimationClip[] },
    asset.mesh as unknown as { animations?: THREE.AnimationClip[] },
  ];
  const clips: THREE.AnimationClip[] = [];
  for (const source of sources) {
    if (Array.isArray(source.animations)) clips.push(...source.animations);
  }
  return clips;
}

async function run(): Promise<P0Result> {
  const vmdRequests: string[] = [];
  const origFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (/\.vmd(\?|$)/i.test(url)) vmdRequests.push(url);
    return origFetch(input, init);
  }) as typeof window.fetch;
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (
    method: string,
    url: string | URL,
    async?: boolean,
    user?: string | null,
    password?: string | null,
  ): void {
    if (/\.vmd(\?|$)/i.test(String(url))) vmdRequests.push(String(url));
    origOpen.call(this, method, url, async ?? true, user ?? null, password ?? null);
  } as typeof XMLHttpRequest.prototype.open;

  const asset = await loadCharacter("baixi");
  const mesh = asset.mesh as THREE.SkinnedMesh;
  const geometryData = mesh.geometry.userData as MmdGeometryUserData;
  const ikDefs = geometryData.MMD?.iks ?? [];
  const bones = mesh.skeleton?.bones ?? [];
  const boneNames = bones.map((b) => b.name);
  const boneNameSet = new Set(boneNames);
  const missingBones = CORE_BONES.filter((name) => !boneNameSet.has(name));
  const ikSummary = ikDefs.map((ik) => ({
    target: boneNames[ik.target] ?? `#${ik.target}`,
    effector: boneNames[ik.effector] ?? `#${ik.effector}`,
    links: ik.links.map((l) => boneNames[l.index] ?? `#${l.index}`),
  }));

  const scene = new THREE.Scene();
  const view = new HugeView(scene, asset, 44);
  const rig = view.rig;
  const legBones = [
    rig.bones.thigh[0],
    rig.bones.thigh[1],
    rig.bones.shin[0],
    rig.bones.shin[1],
    rig.bones.foot[0],
    rig.bones.foot[1],
  ];
  const rootPos = new THREE.Vector3();
  const legMotions = new Map<THREE.Bone, THREE.Vector3[]>();
  for (const b of legBones) legMotions.set(b, []);
  const footRelSamples: THREE.Vector3[] = [];
  const targetRelSamples: THREE.Vector3[] = [];
  const frameError = (pose: ReturnType<HugeView["poseState"]>, side: 0 | 1): number => {
    const target = new THREE.Vector3().fromArray(pose.legs[side].targetWorld);
    return worldPos(rig.bones.foot[side]).distanceTo(target);
  };
  const collect = (
    pose: ReturnType<HugeView["poseState"]>,
    track: boolean,
  ): number => {
    let err = 0;
    rig.root.getWorldPosition(rootPos);
    for (const side of [0, 1] as const) {
      const footWorld = worldPos(rig.bones.foot[side]);
      const target = new THREE.Vector3().fromArray(pose.legs[side].targetWorld);
      err = Math.max(err, footWorld.distanceTo(target));
      if (track) {
        footRelSamples.push(footWorld.clone().sub(rootPos));
        targetRelSamples.push(target.clone().sub(rootPos));
        for (const b of legBones) {
          legMotions.get(b)!.push(worldPos(b).sub(rootPos));
        }
      }
    }
    return err;
  };

  const state44 = beginWalkState(44, 512);
  let state = state44;
  let player: PlayerState = createPlayerState({ yaw: state.yaw });
  view.resetPlantYaw(state.yaw);
  const frames = 60;
  let legResidualMax = 0;
  for (let f = 0; f < frames; f += 1) {
    const out = tickPlayer(state, player, 1 / 60);
    state = out.state;
    const pose = view.poseState(state, 1 / 60);
    legResidualMax = Math.max(legResidualMax, collect(pose, true));
  }
  const drivenMotion = maxMotion(footRelSamples);
  const targetMotion = maxMotion(targetRelSamples);
  const boneMotion = legBones.map((b) => ({
    name: b.name,
    motion: maxMotion(legMotions.get(b) ?? []),
  }));

  const idleState = createSkillState({
    h: 44,
    yaw: -Math.PI,
    worldBoundary: 512,
    walkSpeedFactor: 0.32,
  });
  view.resetPlantYaw(idleState.yaw);
  let legResidualIdleMax = 0;
  let idle = idleState;
  player = createPlayerState({ yaw: idle.yaw });
  for (let f = 0; f < 30; f += 1) {
    const out = tickPlayer(idle, player, 1 / 60);
    idle = out.state;
    const pose = view.poseState(idle, 1 / 60);
    legResidualIdleMax = Math.max(legResidualIdleMax, collect(pose, false));
  }

  const scaledHeight = 150;
  let scaled = beginWalkState(scaledHeight, 2048);
  view.resetPlantYaw(scaled.yaw);
  player = createPlayerState({ yaw: scaled.yaw });
  let legResidualScaledMax = 0;
  for (let f = 0; f < frames; f += 1) {
    const out = tickPlayer(scaled, player, 1 / 60);
    scaled = out.state;
    const pose = view.poseState(scaled, 1 / 60);
    legResidualScaledMax = Math.max(legResidualScaledMax, collect(pose, false));
  }

  const animations = collectObservedAnimations(view, asset);
  const clips = animations.length;
  const legTracks = animations
    .flatMap((clip) => clip.tracks ?? [])
    .map((track) => track.name)
    .filter((name) => /足|ひざ|thigh|shin|foot|leg/i.test(name));
  const hasMixer =
    Object.keys(view).some((key) => /mixer|actions/i.test(key)) ||
    "mixer" in (view.rig as unknown as Record<string, unknown>) ||
    "animationMixer" in (view as unknown as Record<string, unknown>);
  const observedLegWorld = legBones.length === 6 && legBones.every(Boolean);
  const driver = hasMixer ? "animationMixer" : observedLegWorld ? "ik" : "none";

  const result: P0Result = {
    ok: true,
    driver,
    ikSummary,
    coreBones: CORE_BONES,
    missingBones,
    boneNames,
    blinkAvailable: rig.morphIndices[0] >= 0,
    clips,
    vmdRequests,
    legTracks,
    boneMotion,
    targetMotion,
    drivenMotion,
    legResidualMax,
    legResidualIdleMax,
    legResidualScaledMax,
    residualSource: "foot-bone-world-vs-plan-targetWorld",
    scaledHeight,
    frames,
    boneCount: boneNames.length,
  };
  window.__p0 = result;
  return result;
}

run().catch((e: unknown) => {
  window.__p0 = { ok: false, error: String((e as { message?: string })?.message ?? e) };
});
