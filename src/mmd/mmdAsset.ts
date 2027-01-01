import * as THREE from "three";
import { MMDLoader } from "three/examples/jsm/loaders/MMDLoader.js";
import { Dp } from "../gen/foot";
import {
  isValidSoleShapes,
  matchFootBones,
  sampleSoleShapeFromPoints,
  fallbackSoleFromBox,
  type SamplePoint,
} from "../core/shoeShape";
import type { LocalBoxLike } from "../core/footstep";
import type { SoleShapeLike } from "../types/arena";

export type MmdModelId = "xiaye1" | "baixi";

export const MODEL_PMX: Record<MmdModelId, string> = {
  xiaye1: "xiaye1.pmx",
  baixi: "女仆白希安全裤.pmx",
};

export interface MmdAsset {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh | THREE.Object3D;
  localBox: LocalBoxLike;
  rawHeight: number;
  normalizedHeight: number;
  footBones: [THREE.Bone, THREE.Bone] | null;
  soleShapes: SoleShapeLike[];
  shoeSource: "gen-Dp" | "fallback-sample";
  shoeDebug: Record<string, unknown>;
}



function firstSkinnedMesh(root: THREE.Object3D): THREE.SkinnedMesh | null {
  if ((root as THREE.SkinnedMesh).isSkinnedMesh) return root as THREE.SkinnedMesh;
  let found: THREE.SkinnedMesh | null = null;
  root.traverse((obj) => {
    if (!found && (obj as THREE.SkinnedMesh).isSkinnedMesh) found = obj as THREE.SkinnedMesh;
  });
  return found;
}

function sampleFallbackSoles(
  root: THREE.Object3D,
  mesh: THREE.SkinnedMesh | null,
  footBones: [THREE.Bone, THREE.Bone] | null,
): SoleShapeLike[] | null {
  if (!mesh || !mesh.geometry || !mesh.skeleton || !footBones) return null;
  const posAttr = mesh.geometry.getAttribute("position");
  if (!posAttr) return null;
  root.updateMatrixWorld(true);
  const skinned = mesh as THREE.SkinnedMesh & {
    getVertexPosition?: (index: number, target: THREE.Vector3) => THREE.Vector3;
  };
  if (typeof skinned.getVertexPosition !== "function") return null;
  const ankles = footBones.map((b) => {
    const p = new THREE.Vector3();
    b.getWorldPosition(p);
    return p;
  });
  const collected: SamplePoint[][] = [[], []];
  const v = new THREE.Vector3();
  const stride = Math.max(1, Math.floor(posAttr.count / 60000));
  for (let i = 0; i < posAttr.count; i += stride) {
    skinned.getVertexPosition(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    for (let f = 0; f < 2; f += 1) {
      const a = ankles[f];
      if (Math.abs(v.x - a.x) > 0.2 || Math.abs(v.z - a.z) > 0.2) continue;
      if (v.y > a.y + 0.06 || v.y < a.y - 0.25) continue;
      collected[f].push({ x: v.x, y: v.y, z: v.z });
    }
  }
  const out: SoleShapeLike[] = [];
  for (let f = 0; f < 2; f += 1) {
    const shape = sampleSoleShapeFromPoints(collected[f], ankles[f]);
    out.push(shape ?? fallbackSoleFromBox(0.02, 0.06));
  }
  return out;
}

export async function loadCharacter(model: MmdModelId = "baixi"): Promise<MmdAsset> {
  // branch-justification: ?model=xiaye1 selects an optional user-supplied PMX; default is the bundled Baixi model
  const dir = model === "baixi" ? "Baixi" : "xiaye1";
  const pmxUrl = `./mmd/${dir}/${encodeURIComponent(MODEL_PMX[model])}`;
  const loader = new MMDLoader();
  loader.setResourcePath(`./mmd/${dir}/`);
  const loaded = await new Promise<THREE.SkinnedMesh>((resolve, reject) => {
    loader.load(
      pmxUrl,
      (mesh: THREE.SkinnedMesh) => resolve(mesh),
      undefined,
      (err: unknown) =>
        reject(new Error(`mmd load failed: ${String((err as { message?: string })?.message ?? err)}`)),
    );
  });
  const root = new THREE.Group();
  root.name = `mmd-${dir}`;
  root.add(loaded);
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(loaded);
  const rawHeight = box.max.y - box.min.y;
  if (!(rawHeight > 1e-6)) throw new Error("mmd: invalid model bounding box");
  const s = 1 / rawHeight;
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  loaded.scale.multiplyScalar(s);
  loaded.position.set(-cx * s, -box.min.y * s, -cz * s);
  loaded.traverse((obj) => {
    const anyObj = obj as { frustumCulled?: boolean; visible?: boolean };
    anyObj.frustumCulled = false;
    if (typeof anyObj.visible === "boolean") anyObj.visible = true;
  });
  root.updateMatrixWorld(true);

  const normalizedBox = new THREE.Box3().setFromObject(loaded);
  const localBox: LocalBoxLike = {
    min: { x: normalizedBox.min.x, y: normalizedBox.min.y, z: normalizedBox.min.z },
    max: { x: normalizedBox.max.x, y: normalizedBox.max.y, z: normalizedBox.max.z },
  };
  const normalizedHeight = normalizedBox.max.y - normalizedBox.min.y;

  const skinned = firstSkinnedMesh(loaded);
  const bones = skinned?.skeleton?.bones ?? [];
  root.updateMatrixWorld(true);
  const boneCandidates = bones.map((bone) => {
    const worldPos = new THREE.Vector3();
    bone.getWorldPosition(worldPos);
    return { bone, name: bone.name, world: { x: worldPos.x, y: worldPos.y, z: worldPos.z } };
  });
  const matched = matchFootBones(boneCandidates);
  const footBones: [THREE.Bone, THREE.Bone] | null = matched ? [matched[0].bone, matched[1].bone] : null;

  let soleShapes: SoleShapeLike[] | null = null;
  let shoeSource: "gen-Dp" | "fallback-sample" = "fallback-sample";
  const shoeDebug: Record<string, unknown> = {
    boneCount: bones.length,
    matchedFootBones: footBones ? [footBones[0].name, footBones[1].name] : null,
    dpTried: [],
  };
  const dpTried = shoeDebug.dpTried as unknown[];
  const summarizeSole = (raw: unknown): unknown => {
    if (!Array.isArray(raw)) return raw === null || raw === undefined ? raw : String(raw);
    return raw.map((item) => {
      if (!item || typeof item !== "object") return item ?? null;
      const s = item as Record<string, unknown>;
      return {
        low: s.low,
        right: s.right,
        forward: s.forward,
        width: s.width,
        length: s.length,
        yaw: s.yaw,
        rows: Array.isArray(s.rows) ? s.rows.length : -1,
      };
    });
  };
  if (footBones && skinned) {
    const models: Array<[string, unknown]> = [
      ["root", root],
      ["skinned", skinned],
    ];
    for (const [label, model] of models) {
      try {
        const dpOut: unknown = Dp({
          model,
          legs: [{ foot: footBones[0] }, { foot: footBones[1] }],
        });
        const valid = isValidSoleShapes(dpOut);
        dpTried.push({ label, valid, raw: summarizeSole(dpOut) });
        if (!soleShapes && valid) {
          soleShapes = dpOut as SoleShapeLike[];
          shoeSource = "gen-Dp";
          break;
        }
      } catch (e) {
        dpTried.push({ label, thrown: String((e as { message?: string })?.message ?? e) });
      }
    }
  } else {
    dpTried.push({ skipped: !footBones ? "no foot bones" : "no skinned mesh" });
  }
  if (!soleShapes) {
    const sampled = sampleFallbackSoles(root, skinned, footBones);
    soleShapes = sampled ?? [fallbackSoleFromBox(0.02, 0.06), fallbackSoleFromBox(0.02, 0.06)];
    shoeSource = "fallback-sample";
    shoeDebug.fallbackShapes = summarizeSole(soleShapes);
  }

  return {
    root,
    mesh: loaded,
    localBox,
    rawHeight,
    normalizedHeight,
    footBones,
    soleShapes,
    shoeSource,
    shoeDebug,
  };
}
