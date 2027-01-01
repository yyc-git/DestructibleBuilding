import * as THREE from "three";
import {
  DEFAULTS,
  FootIndex,
  RigStatic,
  SkillState,
  IDLE_FINGER_BONE_COUNT,
  IDLE_FINGER_KEYS,
  computeWalkLean,
  createArmChannels,
  createIdleChannels,
  createWalkBody,
  expSmooth,
  fillBasePose,
  fillIdleChannels,
  fillWalkBody,
  sampleIdleFingerQuats,
  isIdleActive,
  isWalking,
  planLegPose,
  solveLegIK,
  solvePelvisHeight,
  updateIdleWeight,
  type ArmChannels,
  type IdleChannels,
  computeMorphWeights,
  crawlTargets,
  crawlWeight,
  createCrawlTargets,
  createSpringState,
  resetSpringState,
  tickSpring,
  setSpringRestGeometry,
  SPRING_JOINTS,
  SPRING_ANCHORS,
  SPRING_COLLIDERS,
  SPRING_JOINT_COUNT,
  SPRING_COLLISION_COUNT,
  SPRING_JOINT_PARENT,
  SPRING_CHILD_JOINT,
  SYNERGY_BONE,
  WALK_RECIPE,
  SLAM_RECIPE,
  createSynergyOutput,
  fillSynergy,
  syncWalkRecipe,
  clamp,
  ORACLE_PALM_BIND,
  createMotionState,
  tickMotionState,
  qpAdjustArm,
  createLookState,
  stepLook,
  type MotionState,
  type LookState,
  type SpringState,
  type SynergyDrivers,
  type SynergyOutput,
  type SynergyRecipe,
} from "../ik";
// D26 superseded: 手 IK / 拍手内部历史路径，直接引用内部模块（不经公共 barrel）
import {
  ArmIKInput,
  ArmIKOut,
  HandGrabInput,
  HandGrabOut,
  PalmSlamInput,
  PalmSlamOut,
  blendQuat,
  fillHandGrabTarget,
  fillPalmSlam,
  solveArmIK,
} from "../ik/arm-ik";
import { clearSlamCapture } from "../ik/slam";
import { BONE_MAP, FINGER_BONE_MAP, FINGER_SEGMENTS, normalizeBodyHeight } from "./rig-map";
export interface MmdBones {
  hips: THREE.Bone;
  spine: THREE.Bone;
  neck: THREE.Bone;
  head: THREE.Bone;
  thigh: [THREE.Bone, THREE.Bone];
  shin: [THREE.Bone, THREE.Bone];
  foot: [THREE.Bone, THREE.Bone];
  thighParent: [THREE.Bone, THREE.Bone];
  upperBody2: THREE.Bone;
  shoulder: [THREE.Bone, THREE.Bone];
  upperArm: [THREE.Bone, THREE.Bone];
  foreArm: [THREE.Bone, THREE.Bone];
  hand: [THREE.Bone, THREE.Bone];
  all: THREE.Bone[];
}

export interface RigFixture {
  upper: [number, number];
  lower: [number, number];
  sole: [number, number];
  hips: [number, number, number];
  thighs: [[number, number, number], [number, number, number]];
  shins: [[number, number, number], [number, number, number]];
  feet: [[number, number, number], [number, number, number]];
  footRestWorldQuat: [
    [number, number, number, number],
    [number, number, number, number],
  ];
  restQuats: Record<string, [number, number, number, number]>;
  normHeight: number;
}

export interface GrantEntry {
  bone: THREE.Bone;
  parentBone: THREE.Bone;
  ratio: number;
}

export interface MmdRig {
  root: THREE.Group;
  model: THREE.SkinnedMesh;
  bones: MmdBones;
  rig: RigStatic;
  restQuats: Map<THREE.Object3D, THREE.Quaternion>;
  grants: GrantEntry[];
  grantsSkippedNonFinite: number;
  footRestWorldQuat: [THREE.Quaternion, THREE.Quaternion];
  plantYaw: [number, number];
  walkLean: THREE.Vector3;
  stompLookPitch: number;
  stompLookYaw: number;
  stompLookWeight: number;
  idleWeight: number;
  armAmount: number;
  armPhase: number;
  armLastGaitPhase: number;
  armTrackPhase: boolean;
  fixture: RigFixture;
  skeletonRest: Array<{
    bone: THREE.Bone;
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
  }>;
  fingerBones: Array<Array<THREE.Bone | undefined>>;
  armSpanRest: number;
  armTarget: [THREE.Bone | null, THREE.Bone | null];
  wristOffsetRest: [THREE.Vector3, THREE.Vector3];
  foreArmRestWorldQuat: [THREE.Quaternion, THREE.Quaternion];
  palmNormalLocal: [THREE.Vector3, THREE.Vector3];
  grabTargetWorldQuat: THREE.Quaternion;
  grabResidual: number;
  slamResidual: number;
  slamArmCaptured: boolean;
  slamArmSide: 0 | 1;
  slamArmUpper: THREE.Quaternion;
  slamArmFore: THREE.Quaternion;
  slamArmHand: THREE.Quaternion;
  slamArmFingers: THREE.Quaternion[];
  slamSynergyCaptured: boolean;
  slamArmSynergy: THREE.Quaternion[];
  slamSynergyBones: THREE.Bone[];
  morphIndices: [number, number, number];
  morphWeights: Float32Array;
  spring: SpringState;
  springJoints: Array<{ bone: THREE.Bone; restLocalQuat: THREE.Quaternion }>;
  springColliders: Array<{
    bone: THREE.Bone;
    localPos: THREE.Vector3;
    localQuat: THREE.Quaternion;
  }>;
  springHeads: Float32Array;
  springFrames: Float32Array;
  springColliderPos: Float32Array;
  springColliderQuat: Float32Array;
  springMissingBones: string[];
  springMatchedJointCount: number;
  // 单子步（poseRig 一次 applySpring）耗时；每渲染帧至多 ~4 子步
  springTickMs: number;
  normQuat: THREE.Quaternion;
  normQuatInv: THREE.Quaternion;
  bindLook: THREE.Vector3;
  eye: number;
  motion: MotionState;
  motionPoseTime: number;
  motionPoseReady: boolean;
  look: LookState;
  headCarryWeight: number;
  headCarryNeck: THREE.Quaternion;
  headCarryHead: THREE.Quaternion;
  prevNeckQuat: THREE.Quaternion;
  prevHeadQuat: THREE.Quaternion;
  mechLookWeight: number;
  mechLookNeck: THREE.Quaternion;
  mechLookHead: THREE.Quaternion;
  actionLookElapsed: number;
  actionLookNeck: THREE.Quaternion;
  actionLookHead: THREE.Quaternion;
  lookPrevNeck: THREE.Quaternion;
  lookPrevHead: THREE.Quaternion;
  lookPrevReady: boolean;
  walkLookWeight: number;
  walkLookTracking: boolean;
  walkLookNeck: THREE.Quaternion;
  walkLookHead: THREE.Quaternion;
  palmBind: [PalmBindSide, PalmBindSide];
}

export interface PalmBindJoint {
  bone: THREE.Bone;
  local: THREE.Vector3;
  bind: number;
  i: number;
  j: number;
  key: string;
}

export interface PalmBindSide {
  offset: THREE.Quaternion;
  joints: PalmBindJoint[];
}

const SCRATCH_ROOT_QUAT = new THREE.Quaternion();
const SCRATCH_ROOT_EULER = new THREE.Euler();
const SCRATCH_IDLE_QUAT = new THREE.Quaternion();
const SCRATCH_IDLE_EULER = new THREE.Euler();
const IDLE_CHANNELS: IdleChannels = createIdleChannels();
const ARM_CHANNELS: ArmChannels = createArmChannels();
const SCRATCH_SPRING_PARENT_Q = new THREE.Quaternion();
const SCRATCH_SPRING_V = new THREE.Vector3();
const SCRATCH_SPRING_Q = new THREE.Quaternion();
const SCRATCH_SPRING_LOCAL_Q = new THREE.Quaternion();
const SCRATCH_ARM_QUAT = new THREE.Quaternion();
const SCRATCH_ARM_EULER = new THREE.Euler();
const SCRATCH_SPINE_EULER = new THREE.Euler();
const SCRATCH_SYNERGY_QUAT = new THREE.Quaternion();
const SCRATCH_SYNERGY_EULER = new THREE.Euler();
const SYNERGY_OUT: SynergyOutput = createSynergyOutput();
const SYNERGY_DRIVERS: SynergyDrivers = {
  phase: 0,
  amount: 0,
  swing: 0,
  targetDx: 0,
  targetDy: 0,
  targetDz: 0,
  speed: 0,
  impactAge: -1,
  impactAmp: 0,
  contact: 0,
};
// Xiaye1 rig: local MMD Euler axis signs are all +1 (cross-rig normalization point).
const SYNERGY_AXIS_SIGN: readonly number[] = [
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
];
const WALK_SYNERGY_MASK =
  (1 << SYNERGY_BONE.SPINE) |
  (1 << SYNERGY_BONE.HEAD) |
  (1 << SYNERGY_BONE.NECK) |
  (1 << SYNERGY_BONE.UPPER_BODY2) |
  (1 << SYNERGY_BONE.UPPER_ARM_L) |
  (1 << SYNERGY_BONE.UPPER_ARM_R) |
  (1 << SYNERGY_BONE.FOREARM_L) |
  (1 << SYNERGY_BONE.FOREARM_R) |
  (1 << SYNERGY_BONE.HAND_L) |
  (1 << SYNERGY_BONE.HAND_R);
const ALL_SYNERGY_MASK = (1 << 14) - 2;
// branch-justification: ① 踩踏动作期头/颈必须保持 rest（手测：头不歪），屏蔽 action 分支里 walk 残留 synergy 对 neck/head 的写入 ② 仅动作期屏蔽 NECK/HEAD 两位，其余骨骼行为不变
const ACTION_SYNERGY_MASK =
  ALL_SYNERGY_MASK & ~((1 << SYNERGY_BONE.NECK) | (1 << SYNERGY_BONE.HEAD));
const WALK_BODY = createWalkBody();
const WALK_BODY_INPUT = { walking: false, phase: 0, amount: 0, swing: 0 };
const ARM_SIDES = [0, 1] as const;
const IDLE_FINGER_DATA = new Float32Array(IDLE_FINGER_BONE_COUNT * IDLE_FINGER_KEYS * 2);
const GRAB_FINGER_QUAT = new THREE.Quaternion();
const GRAB_FK_UPPER = new THREE.Quaternion();
const GRAB_FK_FORE = new THREE.Quaternion();
const GRAB_FK_HAND = new THREE.Quaternion();
const SCRATCH_V1 = new THREE.Vector3();
const SCRATCH_V2 = new THREE.Vector3();
const SCRATCH_V3 = new THREE.Vector3();
const SCRATCH_V4 = new THREE.Vector3();
const SCRATCH_V5 = new THREE.Vector3();
const SCRATCH_Q1 = new THREE.Quaternion();
const SCRATCH_Q2 = new THREE.Quaternion();
const SCRATCH_Q3 = new THREE.Quaternion();
const SCRATCH_Q4 = new THREE.Quaternion();
const SCRATCH_GRANT_QUAT = new THREE.Quaternion();
const SV1 = new THREE.Vector3();
const SV2 = new THREE.Vector3();
const SV3 = new THREE.Vector3();
const SV4 = new THREE.Vector3();
const SV5 = new THREE.Vector3();
const SV6 = new THREE.Vector3();
const SV7 = new THREE.Vector3();
const SQ1 = new THREE.Quaternion();
const SQ2 = new THREE.Quaternion();
const SQ3 = new THREE.Quaternion();
const SQ4 = new THREE.Quaternion();
const SQ5 = new THREE.Quaternion();
const SQI_UPPER = new THREE.Quaternion();
const SQI_FORE = new THREE.Quaternion();
const SQI_HAND = new THREE.Quaternion();
const FINGER_IK_Q: THREE.Quaternion[] = Array.from(
  { length: 15 },
  () => new THREE.Quaternion(),
);
const ARM_IK_INPUT: ArmIKInput = {
  h: 44,
  side: 1,
  upper: 0.2,
  lower: 0.2,
  shoulderWorld: new THREE.Vector3(),
  elbowWorld: new THREE.Vector3(),
  handWorld: new THREE.Vector3(),
  targetWorld: new THREE.Vector3(),
  elbowHint: new THREE.Vector3(),
  upperWorldQuat: new THREE.Quaternion(),
  lowerWorldQuat: new THREE.Quaternion(),
  upperParentWorldQuat: new THREE.Quaternion(),
  lowerParentWorldQuat: new THREE.Quaternion(),
};
const ARM_IK_OUT: ArmIKOut = {
  upperWorldQuat: new THREE.Quaternion(),
  foreArmWorldQuat: new THREE.Quaternion(),
  upperLocalQuat: new THREE.Quaternion(),
  foreArmLocalQuat: new THREE.Quaternion(),
  elbowWorld: new THREE.Vector3(),
  reachedWorld: new THREE.Vector3(),
  residual: 0,
  extension: 0,
  clampLow: false,
  clampHigh: false,
  degenerate: false,
  valid: true,
};
const GRAB_IN: HandGrabInput = { t: 0, x: 0, y: 0, z: 0, side: "right" };
const GRAB_OUT: HandGrabOut = {
  active: false,
  side: "right",
  sideIndex: 1,
  t: 0,
  ease: 0,
  fingerCurl: 0,
  target: new THREE.Vector3(),
};
const PALM_SLAM_IN: PalmSlamInput = {
  h: 44,
  x: 0,
  z: 0,
  side: "right",
  phase: "hold",
  phaseT: 1,
  lift: 0,
  palmNormalWorld: new THREE.Vector3(),
  handWorldQuat: new THREE.Quaternion(),
  shoulderWorld: new THREE.Vector3(),
};
const PALM_SLAM_OUT: PalmSlamOut = {
  active: false,
  side: "right",
  sideIndex: 1,
  target: new THREE.Vector3(),
  palmTarget: new THREE.Vector3(),
  lift: 0,
  handWorldQuat: new THREE.Quaternion(),
  reachableDist: 0,
};

const MECH_X = new THREE.Vector3(1, 0, 0);
const MECH_Y = new THREE.Vector3(0, 1, 0);
const MECH_V1 = new THREE.Vector3();
const MECH_V2 = new THREE.Vector3();
const MECH_V3 = new THREE.Vector3();
const MECH_V4 = new THREE.Vector3();
const MECH_V5 = new THREE.Vector3();
const MECH_V6 = new THREE.Vector3();
const MECH_V7 = new THREE.Vector3();
const MECH_LOW1 = new THREE.Vector3(0.51, -0.78, 0.22);
const MECH_LOW2 = new THREE.Vector3(-0.35, 0.36, 0.8);
const MECH_Q1 = new THREE.Quaternion();
const MECH_Q2 = new THREE.Quaternion();
const MECH_Q3 = new THREE.Quaternion();
const MECH_Q4 = new THREE.Quaternion();
const MECH_Q5 = new THREE.Quaternion();
const MECH_Q6 = new THREE.Quaternion();
const MECH_Q7 = new THREE.Quaternion();
const MECH_MAT = new THREE.Matrix4();
const worldPos = (o: THREE.Object3D): THREE.Vector3 => {
  const v = new THREE.Vector3();
  o.getWorldPosition(v);
  return v;
};
const worldQuat = (o: THREE.Object3D): THREE.Quaternion => {
  const q = new THREE.Quaternion();
  o.getWorldQuaternion(q);
  return q;
};

function collectBones(model: THREE.Object3D): Map<string, THREE.Bone> {
  const map = new Map<string, THREE.Bone>();
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) {
      const b = o as THREE.Bone;
      map.set(b.name.toLowerCase().replace(/ /g, ""), b);
    }
  });
  return map;
}

function requireBone(map: Map<string, THREE.Bone>, name: string): THREE.Bone {
  const b = map.get(name.toLowerCase().replace(/ /g, ""));
  if (!b) throw new Error(`MMD rig missing bone: ${name}`);
  return b;
}

function buildPalmBindSide(
  data: (typeof ORACLE_PALM_BIND)[number],
  fingerBones: Array<THREE.Bone | undefined>,
  side: number,
): PalmBindSide {
  const offset = new THREE.Quaternion(
    data.offset[0],
    data.offset[1],
    data.offset[2],
    data.offset[3],
  );
  const joints: PalmBindJoint[] = data.joints.map((j) => {
    const bone = fingerBones[j.bone];
    if (!bone) throw new Error(`missing finger bone for palm bind side ${side} ${j.key}`);
    return {
      bone,
      local: new THREE.Vector3(j.local[0], j.local[1], j.local[2]),
      bind: j.bind,
      i: j.i,
      j: j.j,
      key: j.key,
    };
  });
  return { offset, joints };
}

const WALK_HEAD_CARRY_RATE = 2.5;
const STOMP_LOOK_RETURN_RATE = 4.8;
const STOMP_LOOK_IDLE_PITCH = 0.222;
const STOMP_LOOK_ACTION_RAMP = 0.2;
const STOMP_X_AXIS = new THREE.Vector3(1, 0, 0);
const STOMP_Y_AXIS = new THREE.Vector3(0, 1, 0);

export function buildRig(model: THREE.SkinnedMesh): MmdRig {
  const boneMap = collectBones(model);
  const thigh: [THREE.Bone, THREE.Bone] = [
    requireBone(boneMap, BONE_MAP.thigh[0]),
    requireBone(boneMap, BONE_MAP.thigh[1]),
  ];
  const shin: [THREE.Bone, THREE.Bone] = [
    requireBone(boneMap, BONE_MAP.shin[0]),
    requireBone(boneMap, BONE_MAP.shin[1]),
  ];
  const foot: [THREE.Bone, THREE.Bone] = [
    requireBone(boneMap, BONE_MAP.foot[0]),
    requireBone(boneMap, BONE_MAP.foot[1]),
  ];
  const thighParent: [THREE.Bone, THREE.Bone] = [
    requireBone(boneMap, BONE_MAP.thighParent[0]),
    requireBone(boneMap, BONE_MAP.thighParent[1]),
  ];
  const shoulder: [THREE.Bone, THREE.Bone] = [
    requireBone(boneMap, BONE_MAP.shoulder[0]),
    requireBone(boneMap, BONE_MAP.shoulder[1]),
  ];
  const upperArm: [THREE.Bone, THREE.Bone] = [
    requireBone(boneMap, BONE_MAP.upperArm[0]),
    requireBone(boneMap, BONE_MAP.upperArm[1]),
  ];
  const foreArm: [THREE.Bone, THREE.Bone] = [
    requireBone(boneMap, BONE_MAP.foreArm[0]),
    requireBone(boneMap, BONE_MAP.foreArm[1]),
  ];
  const hand: [THREE.Bone, THREE.Bone] = [
    requireBone(boneMap, BONE_MAP.hand[0]),
    requireBone(boneMap, BONE_MAP.hand[1]),
  ];
  const hipsBone = requireBone(boneMap, BONE_MAP.hips);
  const spineBone = requireBone(boneMap, BONE_MAP.spine);
  const neckBone = requireBone(boneMap, BONE_MAP.neck);
  const headBone = requireBone(boneMap, BONE_MAP.head);
  const upperBody2 = requireBone(boneMap, BONE_MAP.upperBody2);
  const bones: MmdBones = {
    hips: hipsBone,
    spine: spineBone,
    neck: neckBone,
    head: headBone,
    thigh,
    shin,
    foot,
    thighParent,
    upperBody2,
    shoulder,
    upperArm,
    foreArm,
    hand,
    all: [
      thigh[0],
      thigh[1],
      shin[0],
      shin[1],
      foot[0],
      foot[1],
      thighParent[0],
      thighParent[1],
      hipsBone,
      spineBone,
      neckBone,
      headBone,
      upperBody2,
      shoulder[0],
      shoulder[1],
      upperArm[0],
      upperArm[1],
      foreArm[0],
      foreArm[1],
      hand[0],
      hand[1],
    ],
  };

  const morphDict =
    (model as unknown as { morphTargetDictionary?: Record<string, number> })
      .morphTargetDictionary ?? {};
  const morphIndices: [number, number, number] = [
    morphDict["まばたき"] ?? -1,
    morphDict["笑い"] ?? -1,
    morphDict["照れ"] ?? -1,
  ];
  const morphInfluences = (
    model as unknown as { morphTargetInfluences?: number[] }
  ).morphTargetInfluences;
  if (morphInfluences) {
    for (let i = 0; i < morphInfluences.length; i += 1) morphInfluences[i] = 0;
  }

  const root = new THREE.Group();
  root.name = "character";
  const norm = new THREE.Group();
  norm.name = "norm";
  root.add(norm);
  norm.add(model);
  root.updateMatrixWorld(true);

  const lr = worldPos(thigh[0]).sub(worldPos(thigh[1]));
  if (Math.hypot(lr.x, lr.z) > 1e-6) norm.rotation.y = Math.atan2(lr.z, lr.x);
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(model, true);
  const headY = worldPos(bones.head).y;
  const footY = worldPos(foot[0]).y;
  const headToFoot = headY - footY;
  if (!(headToFoot > 0)) throw new Error("invalid MMD rig height");
  const minY = box.min.y;
  const maxY = box.max.y;
  const normHeight = normalizeBodyHeight(minY, maxY);
  const mid = worldPos(foot[1]).add(worldPos(foot[0])).multiplyScalar(0.5);
  norm.scale.setScalar(1 / normHeight);
  norm.position.set(-mid.x, -minY, -mid.z).divideScalar(normHeight);
  root.updateMatrixWorld(true);

  const rig: RigStatic = {
    h: DEFAULTS.height,
    upper: [
      worldPos(thigh[0]).distanceTo(worldPos(shin[0])),
      worldPos(thigh[1]).distanceTo(worldPos(shin[1])),
    ],
    lower: [
      worldPos(shin[0]).distanceTo(worldPos(foot[0])),
      worldPos(shin[1]).distanceTo(worldPos(foot[1])),
    ],
    sole: [worldPos(foot[0]).y, worldPos(foot[1]).y],
  };

  const restQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const b of bones.all) restQuats.set(b, b.quaternion.clone());

  const footRestWorldQuat: [THREE.Quaternion, THREE.Quaternion] = [
    worldQuat(foot[0]),
    worldQuat(foot[1]),
  ];

  const springMissingBones: string[] = [];
  const springJoints: MmdRig["springJoints"] = [];
  const springBoneSet = new Set<THREE.Bone>();
  let springMatchedJointCount = 0;
  for (let i = 0; i < SPRING_JOINT_COUNT; i += 1) {
    const joint = SPRING_JOINTS[i];
    const jointBoneName = joint.boneName ?? "";
    const found = boneMap.get(jointBoneName.toLowerCase().replace(/ /g, ""));
    if (!found) springMissingBones.push(`joint:${joint.id}:${jointBoneName}`);
    const bone = found ?? headBone;
    if (found) {
      springBoneSet.add(found);
      springMatchedJointCount += 1;
    }
    springJoints.push({ bone, restLocalQuat: bone.quaternion.clone() });
  }
  const springState = createSpringState();
  for (let i = 0; i < SPRING_JOINT_COUNT; i += 1) {
    const joint = SPRING_JOINTS[i];
    const bone = springJoints[i].bone;
    const headPos = worldPos(bone);
    const boneQuat = worldQuat(bone);
    const dir = new THREE.Vector3();
    let len = 0;
    const childIndex = SPRING_CHILD_JOINT[i];
    const parentIndex = SPRING_JOINT_PARENT[i];
    if (childIndex >= 0) {
      const childPos = worldPos(springJoints[childIndex].bone);
      dir.subVectors(childPos, headPos);
      len = dir.length();
    }
    if (len < 1e-4 && parentIndex >= 0) {
      const parentPos = worldPos(springJoints[parentIndex].bone);
      dir.subVectors(headPos, parentPos);
      len = dir.length();
    }
    if (len < 1e-4 && joint.parentBoneName) {
      const parentBone = boneMap.get(joint.parentBoneName.toLowerCase().replace(/ /g, ""));
      if (parentBone) {
        dir.subVectors(headPos, worldPos(parentBone));
        len = dir.length();
      }
    }
    if (len < 1e-4) {
      dir.set(0, 1, 0).applyQuaternion(boneQuat);
      len = 0.05;
    }
    const localDir = dir.normalize().applyQuaternion(boneQuat.clone().invert());
    setSpringRestGeometry(springState, i, len, localDir.x, localDir.y, localDir.z);
  }

  const springColliders: MmdRig["springColliders"] = [];
  const normWorldQuat = worldQuat(norm);
  const addSpringCollider = (entry: {
    name: string;
    boneName: string | null;
    position: readonly number[];
    rotation: readonly number[];
  }): void => {
    const entryBoneName = entry.boneName ?? "";
    const found = boneMap.get(entryBoneName.toLowerCase().replace(/ /g, ""));
    if (!found) springMissingBones.push(`collider:${entry.name}:${entryBoneName}`);
    const bone = found ?? hipsBone;
    const worldPoint = new THREE.Vector3(
      entry.position[0],
      entry.position[1],
      entry.position[2],
    ).applyMatrix4(norm.matrixWorld);
    const pmxQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(entry.rotation[0], entry.rotation[1], entry.rotation[2], "XYZ"),
    );
    const worldQ = normWorldQuat.clone().multiply(pmxQuat);
    const localPos = worldPoint.applyMatrix4(bone.matrixWorld.clone().invert());
    const localQuat = worldQuat(bone).invert().multiply(worldQ);
    springColliders.push({ bone, localPos, localQuat });
  };
  for (const collider of SPRING_COLLIDERS) addSpringCollider(collider);
  for (const anchor of SPRING_ANCHORS) addSpringCollider(anchor);
  const springHeads = new Float32Array(SPRING_JOINT_COUNT * 3);
  const springFrames = new Float32Array(SPRING_JOINT_COUNT * 4);
  const springColliderPos = new Float32Array(SPRING_COLLISION_COUNT * 3);
  const springColliderQuat = new Float32Array(SPRING_COLLISION_COUNT * 4);

  const skeletonRest: MmdRig["skeletonRest"] = [];
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) {
      const bone = o as THREE.Bone;
      if (springBoneSet.has(bone)) return;
      skeletonRest.push({
        bone,
        position: bone.position.clone(),
        quaternion: bone.quaternion.clone(),
      });
    }
  });
  const grants: GrantEntry[] = [];
  let grantsSkippedNonFinite = 0;
  // branch-justification: guards optional PMX grant data from MMDLoader/userData
  const rawGrants = (
    model.geometry as {
      userData?: {
        MMD?: {
          grants?: Array<{
            index: number;
            parentIndex: number;
            ratio: number;
            isLocal: boolean;
            affectRotation: boolean;
            affectPosition: boolean;
          }>;
        };
      };
    }
  ).userData?.MMD?.grants;
  if (Array.isArray(rawGrants)) {
    const skeletonBones = model.skeleton?.bones ?? [];
    for (let i = 0; i < rawGrants.length; i += 1) {
      const g = rawGrants[i];
      if (!g || g.isLocal || !g.affectRotation) continue;
      if (!Number.isFinite(g.ratio)) {
        grantsSkippedNonFinite += 1;
        continue;
      }
      const bone = skeletonBones[g.index];
      const parentBone = skeletonBones[g.parentIndex];
      if (!bone || !parentBone) continue;
      grants.push({ bone, parentBone, ratio: g.ratio });
    }
  }
  const fingerBones: Array<Array<THREE.Bone | undefined>> = [[], []];
  for (const side of [0, 1] as const) {
    for (const seg of FINGER_SEGMENTS) {
      for (const fingerName of FINGER_BONE_MAP[seg][side]) {
        const key = fingerName.toLowerCase().replace(/ /g, "");
        fingerBones[side].push(boneMap.get(key));
      }
    }
  }
  for (const side of [0, 1] as const) {
    for (const fb of fingerBones[side]) {
      if (fb && !restQuats.has(fb)) restQuats.set(fb, fb.quaternion.clone());
    }
  }
  const armTarget: [THREE.Bone | null, THREE.Bone | null] = [
    boneMap.get("左腕ＩＫ".toLowerCase().replace(/ /g, "")) ?? null,
    boneMap.get("右腕ＩＫ".toLowerCase().replace(/ /g, "")) ?? null,
  ];
  const foreArmRestWorldQuat: [THREE.Quaternion, THREE.Quaternion] = [
    worldQuat(foreArm[0]),
    worldQuat(foreArm[1]),
  ];
  const wristOffsetRest: [THREE.Vector3, THREE.Vector3] = [
    worldPos(hand[0]).sub(worldPos(foreArm[0])),
    worldPos(hand[1]).sub(worldPos(foreArm[1])),
  ];
  const palmNormalLocal: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 0, 1),
  ];
  for (const side of [0, 1] as const) {
    const tipBone = fingerBones[side][8];
    const indexBone = fingerBones[side][3];
    const pinkyBone = fingerBones[side][12];
    const thumbBone = fingerBones[side][0];
    if (tipBone && indexBone && pinkyBone) {
      const hw = worldPos(hand[side]);
      const tipW = worldPos(tipBone);
      const indexW = worldPos(indexBone);
      const pinkyW = worldPos(pinkyBone);
      const fingerDir = tipW.clone().sub(hw).normalize();
      const across = pinkyW.clone().sub(indexW).normalize();
      const normal = fingerDir.cross(across).normalize();
      if (thumbBone) {
        const thumbOffset = worldPos(thumbBone).sub(hw);
        if (thumbOffset.dot(normal) < 0) normal.negate();
      }
      const handQ = worldQuat(hand[side]);
      palmNormalLocal[side].copy(normal).applyQuaternion(handQ.invert());
    }
  }

  const palmBindSides: [PalmBindSide, PalmBindSide] = [
    buildPalmBindSide(ORACLE_PALM_BIND[0], fingerBones[0], 0),
    buildPalmBindSide(ORACLE_PALM_BIND[1], fingerBones[1], 1),
  ];
  const normQuat = worldQuat(norm).clone();
  const normQuatInv = normQuat.clone().invert();
  const bindLook = new THREE.Vector3(0, 0, 1).applyQuaternion(
    worldQuat(headBone).invert(),
  );
  const eye = worldPos(headBone).y + 0.037;

  const fixture: RigFixture = {
    upper: rig.upper,
    lower: rig.lower,
    sole: rig.sole,
    hips: worldPos(bones.hips).toArray() as [number, number, number],
    thighs: [worldPos(thigh[0]).toArray(), worldPos(thigh[1]).toArray()] as RigFixture["thighs"],
    shins: [worldPos(shin[0]).toArray(), worldPos(shin[1]).toArray()] as RigFixture["shins"],
    feet: [worldPos(foot[0]).toArray(), worldPos(foot[1]).toArray()] as RigFixture["feet"],
    footRestWorldQuat: [footRestWorldQuat[0].toArray(), footRestWorldQuat[1].toArray()] as RigFixture["footRestWorldQuat"],
    restQuats: Object.fromEntries(
      bones.all.map((b) => [b.name, b.quaternion.toArray()]),
    ) as RigFixture["restQuats"],
    normHeight,
  };

  const built: MmdRig = {
    root,
    model,
    bones,
    rig,
    restQuats,
    grants,
    grantsSkippedNonFinite,
    footRestWorldQuat,
    plantYaw: [Math.PI, Math.PI],
    walkLean: new THREE.Vector3(0, 0, 0),
    stompLookPitch: STOMP_LOOK_IDLE_PITCH,
    stompLookYaw: 0,
    stompLookWeight: 1,
    idleWeight: 1,
    armAmount: 0,
    armPhase: 0,
    armLastGaitPhase: 0,
    armTrackPhase: false,
    fixture,
    skeletonRest,
    fingerBones,
    armSpanRest: 0,
    armTarget,
    wristOffsetRest,
    foreArmRestWorldQuat,
    palmNormalLocal,
    grabTargetWorldQuat: new THREE.Quaternion(),
    grabResidual: 0,
    slamResidual: 0,
    slamArmCaptured: false,
    slamArmSide: 1,
    slamArmUpper: new THREE.Quaternion(),
    slamArmFore: new THREE.Quaternion(),
    slamArmHand: new THREE.Quaternion(),
    slamArmFingers: Array.from({ length: 15 }, () => new THREE.Quaternion()),
    slamSynergyCaptured: false,
    slamArmSynergy: Array.from({ length: 9 }, () => new THREE.Quaternion()),
    slamSynergyBones: [
      bones.spine,
      bones.neck,
      bones.head,
      bones.shoulder[0],
      bones.shoulder[1],
      bones.upperArm[0],
      bones.upperArm[1],
      bones.foreArm[0],
      bones.foreArm[1],
    ],
    morphIndices,
    morphWeights: new Float32Array(3),
    spring: springState,
    springJoints,
    springColliders,
    springHeads,
    springFrames,
    springColliderPos,
    springColliderQuat,
    springMissingBones,
    springMatchedJointCount,
    springTickMs: 0,
    normQuat,
    normQuatInv,
    bindLook,
    eye,
    motion: createMotionState(),
    motionPoseTime: 0,
    motionPoseReady: false,
    look: createLookState(),
    headCarryWeight: 0,
    headCarryNeck: new THREE.Quaternion(),
    headCarryHead: new THREE.Quaternion(),
    prevNeckQuat: bones.neck.quaternion.clone(),
    prevHeadQuat: bones.head.quaternion.clone(),
    mechLookWeight: 0,
    mechLookNeck: bones.neck.quaternion.clone(),
    mechLookHead: bones.head.quaternion.clone(),
    actionLookElapsed: -1,
    actionLookNeck: bones.neck.quaternion.clone(),
    actionLookHead: bones.head.quaternion.clone(),
    lookPrevNeck: bones.neck.quaternion.clone(),
    lookPrevHead: bones.head.quaternion.clone(),
    lookPrevReady: false,
    walkLookWeight: 0,
    walkLookTracking: false,
    walkLookNeck: bones.neck.quaternion.clone(),
    walkLookHead: bones.head.quaternion.clone(),
    palmBind: palmBindSides,
  };
  built.armSpanRest = measureArmSpan(built);
  return built;
}

function fkHandWorldInto(rig: MmdRig, side: 0 | 1, out: THREE.Vector3): THREE.Vector3 {
  const fa = rig.bones.foreArm[side];
  fa.getWorldPosition(SCRATCH_V1);
  fa.getWorldQuaternion(SCRATCH_Q1);
  SCRATCH_Q2.copy(rig.foreArmRestWorldQuat[side]).invert();
  SCRATCH_Q1.multiply(SCRATCH_Q2);
  SCRATCH_V2.copy(rig.wristOffsetRest[side])
    .applyQuaternion(SCRATCH_Q1)
    .multiplyScalar(rig.root.scale.x);
  return out.copy(SCRATCH_V1).add(SCRATCH_V2);
}

export function measureArmSpan(rig: MmdRig): number {
  const scale = Math.max(1e-9, Math.abs(rig.root.scale.x));
  rig.bones.hips.getWorldPosition(SCRATCH_V4);
  const cx = SCRATCH_V4.x;
  const cz = SCRATCH_V4.z;
  const reach = (side: 0 | 1): number => {
    fkHandWorldInto(rig, side, SCRATCH_V5);
    return Math.hypot(SCRATCH_V5.x - cx, SCRATCH_V5.z - cz) / scale;
  };
  return (reach(0) + reach(1)) * 0.5;
}

function syncArmTargets(rig: MmdRig): void {
  const root = rig.root;
  for (const side of [0, 1] as const) {
    const target = rig.armTarget[side];
    if (!target) continue;
    const faQ = rig.bones.foreArm[side].getWorldQuaternion(SCRATCH_Q3);
    fkHandWorldInto(rig, side, SCRATCH_V3);
    const parent = target.parent ?? root;
    parent.getWorldScale(SCRATCH_V5);
    const worldScale = SCRATCH_V5.x;
    SCRATCH_V5.copy(rig.bones.hand[side].position)
      .applyQuaternion(faQ)
      .multiplyScalar(worldScale);
    SCRATCH_V3.sub(SCRATCH_V5);
    parent.getWorldQuaternion(SCRATCH_Q4).invert();
    target.position.copy(parent.worldToLocal(SCRATCH_V3));
    target.quaternion.copy(SCRATCH_Q4.multiply(faQ));
  }
}

export function measureHandAttachment(rig: MmdRig): { max: number; left: number; right: number } {
  const dist = (side: 0 | 1): number => {
    rig.bones.hand[side].getWorldPosition(SCRATCH_V4);
    fkHandWorldInto(rig, side, SCRATCH_V5);
    return SCRATCH_V4.distanceTo(SCRATCH_V5);
  };
  const left = dist(0);
  const right = dist(1);
  return { max: Math.max(left, right), left, right };
}

export function handWorldPositions(rig: MmdRig): {
  left: [number, number, number];
  right: [number, number, number];
} {
  const read = (side: 0 | 1): [number, number, number] => {
    rig.bones.hand[side].getWorldPosition(SCRATCH_V4);
    return [SCRATCH_V4.x, SCRATCH_V4.y, SCRATCH_V4.z];
  };
  const left = read(0);
  const right = read(1);
  return { left, right };
}

export function measureFingers(rig: MmdRig): {
  maxRad: number;
  left: number;
  right: number;
  signL: number;
  signR: number;
} {
  const angleOf = (bone: THREE.Bone): number => {
    const q = bone.quaternion;
    const w = Math.max(-1, Math.min(1, Math.abs(q.w)));
    return 2 * Math.acos(w);
  };
  const signOf = (bones: Array<THREE.Bone | undefined>): number => {
    for (const bone of bones) {
      if (!bone) continue;
      const y = bone.quaternion.y;
      if (Math.abs(y) > 1e-4) return Math.sign(y);
    }
    return 0;
  };
  const measure = (side: 0 | 1): number => {
    let max = angleOf(rig.bones.hand[side]);
    for (const bone of rig.fingerBones[side]) {
      if (bone) max = Math.max(max, angleOf(bone));
    }
    return max;
  };
  const left = measure(0);
  const right = measure(1);
  return {
    maxRad: Math.max(left, right),
    left,
    right,
    signL: signOf(rig.fingerBones[0]),
    signR: signOf(rig.fingerBones[1]),
  };
}

export function headWorldPosition(rig: MmdRig): [number, number, number] {
  rig.bones.head.getWorldPosition(SCRATCH_V4);
  return [SCRATCH_V4.x, SCRATCH_V4.y, SCRATCH_V4.z];
}

export interface PoseFrameResult {
  legs: Array<{
    sole: number;
    footWorld: [number, number, number];
    targetWorld: [number, number, number];
    plantYaw: number;
    residual: number;
  }>;
  rootScale: number;
  rootPos: [number, number, number];
  walkLean: [number, number, number];
  idleWeight: number;
}

export function resetRigPlantYaw(rig: MmdRig, yaw: number): void {
  rig.plantYaw = [yaw + Math.PI, yaw + Math.PI];
  rig.walkLean.set(0, 0, 0);
  rig.idleWeight = 1;
  rig.armAmount = 0;
  rig.armPhase = 0;
  rig.armLastGaitPhase = 0;
  rig.armTrackPhase = false;
  clearSlamCapture(rig);
  rig.morphWeights.fill(0);
  resetSpringState(rig.spring);
}

function collectSpringInputs(rig: MmdRig): void {
  for (let i = 0; i < SPRING_JOINT_COUNT; i += 1) {
    const rt = rig.springJoints[i];
    const h = i * 3;
    rt.bone.getWorldPosition(SCRATCH_SPRING_V);
    rig.springHeads[h] = SCRATCH_SPRING_V.x;
    rig.springHeads[h + 1] = SCRATCH_SPRING_V.y;
    rig.springHeads[h + 2] = SCRATCH_SPRING_V.z;
    const parent = rt.bone.parent;
    if (parent) parent.getWorldQuaternion(SCRATCH_SPRING_PARENT_Q);
    else SCRATCH_SPRING_PARENT_Q.identity();
    SCRATCH_SPRING_Q.copy(SCRATCH_SPRING_PARENT_Q).multiply(rt.restLocalQuat);
    const o = i * 4;
    rig.springFrames[o] = SCRATCH_SPRING_Q.x;
    rig.springFrames[o + 1] = SCRATCH_SPRING_Q.y;
    rig.springFrames[o + 2] = SCRATCH_SPRING_Q.z;
    rig.springFrames[o + 3] = SCRATCH_SPRING_Q.w;
  }
  for (let k = 0; k < SPRING_COLLISION_COUNT; k += 1) {
    const col = rig.springColliders[k];
    SCRATCH_SPRING_V.copy(col.localPos).applyMatrix4(col.bone.matrixWorld);
    const p = k * 3;
    rig.springColliderPos[p] = SCRATCH_SPRING_V.x;
    rig.springColliderPos[p + 1] = SCRATCH_SPRING_V.y;
    rig.springColliderPos[p + 2] = SCRATCH_SPRING_V.z;
    col.bone.getWorldQuaternion(SCRATCH_SPRING_Q);
    SCRATCH_SPRING_Q.multiply(col.localQuat);
    const q = k * 4;
    rig.springColliderQuat[q] = SCRATCH_SPRING_Q.x;
    rig.springColliderQuat[q + 1] = SCRATCH_SPRING_Q.y;
    rig.springColliderQuat[q + 2] = SCRATCH_SPRING_Q.z;
    rig.springColliderQuat[q + 3] = SCRATCH_SPRING_Q.w;
  }
}

function applySpring(rig: MmdRig, dt: number): void {
  if (rig.springMissingBones.length > 0) return;
  const started = typeof performance !== "undefined" ? performance.now() : 0;
  collectSpringInputs(rig);
  const scale = rig.root.scale.x;
  tickSpring(rig.spring, rig.springHeads, rig.springFrames, dt, {
    unitScale: scale,
    colliderPos: rig.springColliderPos,
    colliderQuat: rig.springColliderQuat,
    colliderScale: scale / rig.fixture.normHeight,
  });
  let writes = 0;
  let skipped = 0;
  for (let i = 0; i < SPRING_JOINT_COUNT; i += 1) {
    const rt = rig.springJoints[i];
    const bone = rt.bone;
    const o = i * 4;
    const dx = rig.spring.delta[o];
    const dy = rig.spring.delta[o + 1];
    const dz = rig.spring.delta[o + 2];
    const dw = rig.spring.delta[o + 3];
    const rq = rt.restLocalQuat;
    const tx = rq.x * dw + rq.w * dx + rq.y * dz - rq.z * dy;
    const ty = rq.y * dw + rq.w * dy + rq.z * dx - rq.x * dz;
    const tz = rq.z * dw + rq.w * dz + rq.x * dy - rq.y * dx;
    const tw = rq.w * dw - rq.x * dx - rq.y * dy - rq.z * dz;
    const bq = bone.quaternion;
    const dot = Math.abs(tx * bq.x + ty * bq.y + tz * bq.z + tw * bq.w);
    if (dot > 1 - 2e-10) {
      skipped += 1;
      continue;
    }
    bq.set(tx, ty, tz, tw);
    writes += 1;
  }
  rig.spring.metrics.writeBacks = writes;
  rig.spring.metrics.skippedWrites = skipped;
  rig.spring.metrics.totalWrites += writes;
  rig.spring.metrics.totalSkipped += skipped;
  if (started) rig.springTickMs = performance.now() - started;
}

function applyGrants(rig: MmdRig): void {
  const grants = rig.grants;
  for (let i = 0; i < grants.length; i += 1) {
    const g = grants[i];
    SCRATCH_GRANT_QUAT.set(0, 0, 0, 1);
    SCRATCH_GRANT_QUAT.slerp(g.parentBone.quaternion, g.ratio);
    g.bone.quaternion.multiply(SCRATCH_GRANT_QUAT);
  }
}

function applyMorphs(rig: MmdRig, state: SkillState): void {
  computeMorphWeights(state.expression, rig.morphWeights);
  const influences = (
    rig.model as unknown as { morphTargetInfluences?: number[] }
  ).morphTargetInfluences;
  if (!influences) return;
  for (let i = 0; i < influences.length; i += 1) influences[i] = 0;
  for (let c = 0; c < 3; c += 1) {
    const idx = rig.morphIndices[c];
    if (idx >= 0 && idx < influences.length) influences[idx] = rig.morphWeights[c];
  }
}

function resetPoseRoot(rig: MmdRig, state: SkillState): void {
  const root = rig.root;
  root.scale.setScalar(state.h);
  root.rotation.y = state.yaw + Math.PI;
  root.position.copy(state.p);
  for (const [bone, q] of rig.restQuats) bone.quaternion.copy(q);
}

function applyWalkLean(
  rig: MmdRig,
  state: SkillState,
  dt: number,
): { walking: boolean; lean: ReturnType<typeof computeWalkLean> } {
  const walking = isWalking(state);
  const lean = computeWalkLean({
    h: state.h,
    yaw: state.yaw,
    feet: state.feet,
    gait: state.gait,
    velocity: state.velocity,
    sample: state.sample,
    walking,
    dt,
    time: state.time,
    prevLean: rig.walkLean,
    walkSpeedFactor: state.walkSpeedFactor,
  });
  rig.walkLean.copy(lean.walkLean);
  rig.root.position.add(lean.rootWorldOffset);
  fillWalkDrivers(state, SYNERGY_DRIVERS);
  syncWalkRecipe(DEFAULTS);
  fillSynergy(SYNERGY_OUT, WALK_RECIPE, SYNERGY_DRIVERS);
  rig.root.position.y += SYNERGY_OUT.rootY * state.h;
  // (syncWalkRecipe(DEFAULTS) above keeps WALK_RECIPE on default params in the glue path.)
  if (state.action && state.sample) {
    const hips = state.sample.hips;
    const hipsY = hips && Number.isFinite(hips.y) ? hips.y : DEFAULTS.stompHipsBaseline;
    rig.root.position.y +=
      clamp(finiteOr(state.action.mix, 0), 0, 1) *
      (hipsY - DEFAULTS.stompHipsBaseline) *
      state.h;
  }
  return { walking, lean };
}

function fillWalkBodyForState(state: SkillState, walking: boolean): void {
  WALK_BODY_INPUT.walking = walking;
  WALK_BODY_INPUT.phase = state.gait ? state.gait.phase : 0;
  WALK_BODY_INPUT.amount = state.gait ? state.gait.amount : 0;
  WALK_BODY_INPUT.swing = state.swing;
  fillWalkBody(WALK_BODY, WALK_BODY_INPUT, DEFAULTS);
}

function applyWalkBody(rig: MmdRig, state: SkillState, walking: boolean): void {
  fillWalkBodyForState(state, walking);
  const hips = rig.bones.hips;
  const rest = rig.restQuats.get(hips);
  if (rest) hips.quaternion.copy(rest);
  else hips.quaternion.identity();
  if (WALK_BODY.hipsX !== 0 || WALK_BODY.hipsYaw !== 0 || WALK_BODY.hipsRoll !== 0) {
    hips.quaternion.multiply(
      SCRATCH_ARM_QUAT.setFromEuler(
        SCRATCH_ARM_EULER.set(WALK_BODY.hipsX, WALK_BODY.hipsYaw, WALK_BODY.hipsRoll),
      ),
    );
  }
  rig.root.updateMatrixWorld(true);
}

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

function clearSynergyDrivers(d: SynergyDrivers): void {
  d.phase = 0;
  d.amount = 0;
  d.swing = 0;
  d.targetDx = 0;
  d.targetDy = 0;
  d.targetDz = 0;
  d.speed = 0;
  d.impactAge = -1;
  d.impactAmp = 0;
  d.contact = 0;
}

function fillWalkDrivers(state: SkillState, d: SynergyDrivers): void {
  clearSynergyDrivers(d);
  const gait = state.gait;
  if (gait) {
    const amount = clamp(finiteOr(gait.amount, 0), 0, 1);
    d.phase = finiteOr(gait.phase, 0);
    d.amount = amount > 0.02 ? amount : 0;
  }
  d.swing = d.amount > 0 ? finiteOr(state.swing, 0) : 0;
}

function fillSlamDrivers(state: SkillState, d: SynergyDrivers): void {
  clearSynergyDrivers(d);
  const slam = state.slam;
  if (!slam.active) return;
  const total =
    DEFAULTS.slamLiftS + DEFAULTS.slamDropS + DEFAULTS.slamHoldS + DEFAULTS.slamRecoverS;
  const weight = clamp(finiteOr(slam.ikWeight, 0), 0, 1);
  const sideSign = slam.side === "left" ? 1 : -1;
  d.phase = clamp(finiteOr(slam.elapsed, 0) / total, 0, 1);
  d.amount = weight;
  d.swing = sideSign * weight;
  const contactPhase = slam.phase === "hold" || slam.phase === "recover";
  d.impactAge = contactPhase ? Math.max(0, finiteOr(slam.contactAge, 0)) : -1;
  d.impactAmp = contactPhase ? 1 : 0;
  d.contact = slam.contact ? 1 : 0;
}

function synergyBoneFor(rig: MmdRig, bone: number, swapLr: boolean): THREE.Bone | null {
  const b = rig.bones;
  if (bone === SYNERGY_BONE.HIPS) return b.hips;
  if (bone === SYNERGY_BONE.SPINE) return b.spine;
  if (bone === SYNERGY_BONE.UPPER_BODY2) return b.upperBody2;
  if (bone === SYNERGY_BONE.NECK) return b.neck;
  if (bone === SYNERGY_BONE.HEAD) return b.head;
  let side = -1;
  if (
    bone === SYNERGY_BONE.SHOULDER_L ||
    bone === SYNERGY_BONE.UPPER_ARM_L ||
    bone === SYNERGY_BONE.FOREARM_L ||
    bone === SYNERGY_BONE.HAND_L
  ) {
    side = 0;
  } else if (
    bone === SYNERGY_BONE.SHOULDER_R ||
    bone === SYNERGY_BONE.UPPER_ARM_R ||
    bone === SYNERGY_BONE.FOREARM_R ||
    bone === SYNERGY_BONE.HAND_R
  ) {
    side = 1;
  }
  if (side < 0) return null;
  if (swapLr) side = 1 - side;
  if (bone === SYNERGY_BONE.SHOULDER_L || bone === SYNERGY_BONE.SHOULDER_R) return b.shoulder[side];
  if (bone === SYNERGY_BONE.UPPER_ARM_L || bone === SYNERGY_BONE.UPPER_ARM_R) return b.upperArm[side];
  if (bone === SYNERGY_BONE.FOREARM_L || bone === SYNERGY_BONE.FOREARM_R) return b.foreArm[side];
  return b.hand[side];
}

function synergyChannelValue(out: SynergyOutput, bone: number, axis: number): number {
  let sum = 0;
  for (let i = 0; i < out.count; i += 1) {
    if (out.bone[i] === bone && out.axis[i] === axis) sum += out.value[i];
  }
  return sum;
}

function applyWalkArmBone(
  rig: MmdRig,
  target: THREE.Bone,
  bone: number,
  x: number,
  y: number,
  z: number,
): void {
  let bx = 0;
  let by = 0;
  let bz = 0;
  if (bone === SYNERGY_BONE.UPPER_ARM_L) {
    bx = -DEFAULTS.baseArmForward;
    bz = -DEFAULTS.baseArmDrop;
  } else if (bone === SYNERGY_BONE.UPPER_ARM_R) {
    bx = DEFAULTS.baseArmForward;
    bz = DEFAULTS.baseArmDrop;
  } else if (bone === SYNERGY_BONE.FOREARM_L) {
    by = DEFAULTS.baseArmBend;
  } else if (bone === SYNERGY_BONE.FOREARM_R) {
    by = -DEFAULTS.baseArmBend;
  } else if (bone === SYNERGY_BONE.HAND_L) {
    by = DEFAULTS.baseHandCurl;
  } else if (bone === SYNERGY_BONE.HAND_R) {
    by = -DEFAULTS.baseHandCurl;
  }
  const tx = bx + x;
  const ty = by + y;
  const tz = bz + z;
  resetBoneRestQuat(rig, target);
  if (tx !== 0 || ty !== 0 || tz !== 0) {
    target.quaternion.multiply(
      SCRATCH_SYNERGY_QUAT.setFromEuler(SCRATCH_SYNERGY_EULER.set(tx, ty, tz)),
    );
  }
}

function applySynergyChannels(
  rig: MmdRig,
  out: SynergyOutput,
  swapLr: boolean,
  boneMask: number,
  walkArmBase = false,
): void {
  if (out.weight <= 0) return;
  for (let bone = 1; bone < 14; bone += 1) {
    if ((boneMask & (1 << bone)) === 0) continue;
    const sign = bone * 3;
    const x = synergyChannelValue(out, bone, 0) * SYNERGY_AXIS_SIGN[sign];
    const y = synergyChannelValue(out, bone, 1) * SYNERGY_AXIS_SIGN[sign + 1];
    const z = synergyChannelValue(out, bone, 2) * SYNERGY_AXIS_SIGN[sign + 2];
    const target = synergyBoneFor(rig, bone, walkArmBase ? false : swapLr);
    if (!target) continue;
    if (
      walkArmBase &&
      bone >= SYNERGY_BONE.UPPER_ARM_L &&
      bone <= SYNERGY_BONE.HAND_R
    ) {
      applyWalkArmBone(rig, target, bone, x, y, z);
      continue;
    }
    if (x === 0 && y === 0 && z === 0) continue;
    target.quaternion.multiply(
      SCRATCH_SYNERGY_QUAT.setFromEuler(SCRATCH_SYNERGY_EULER.set(x, y, z)),
    );
  }
}

function applySynergy(
  rig: MmdRig,
  recipe: SynergyRecipe,
  swapLr: boolean,
  boneMask: number,
): void {
  fillSynergy(SYNERGY_OUT, recipe, SYNERGY_DRIVERS);
  applySynergyChannels(rig, SYNERGY_OUT, swapLr, boneMask);
}

function applySlamSynergy(rig: MmdRig, state: SkillState): void {
  const slam = state.slam;
  if (!slam.active) return;
  const selectedSide: 0 | 1 = slam.side === "left" ? 0 : 1;
  if (!rig.slamSynergyCaptured) {
    for (let i = 0; i < rig.slamSynergyBones.length && i < rig.slamArmSynergy.length; i += 1) {
      rig.slamArmSynergy[i].copy(rig.slamSynergyBones[i].quaternion);
    }
    rig.slamSynergyCaptured = true;
  } else {
    // Reset to the captured base before applying this frame's additive delta so additive writes do not accumulate.
    // Skip the selected arm chain (indices 5..8): applyPalmSlam owns it via IK.
    for (let i = 0; i < rig.slamSynergyBones.length && i < rig.slamArmSynergy.length; i += 1) {
      if (i === 5 + selectedSide || i === 7 + selectedSide) continue;
      rig.slamSynergyBones[i].quaternion.copy(rig.slamArmSynergy[i]);
    }
  }
  fillSlamDrivers(state, SYNERGY_DRIVERS);
  applySynergy(rig, SLAM_RECIPE, slam.side === "right", ALL_SYNERGY_MASK);
}

function solvePelvisHeightPass(
  rig: MmdRig,
  state: SkillState,
  footTargets: [THREE.Vector3, THREE.Vector3],
): void {
  const thighWorld: [THREE.Vector3, THREE.Vector3] = [
    worldPos(rig.bones.thigh[0]),
    worldPos(rig.bones.thigh[1]),
  ];
  const pelvis = solvePelvisHeight({
    h: state.h,
    upper: rig.rig.upper,
    lower: rig.rig.lower,
    thighWorld,
    footTargets,
    y0: 0,
  });
  rig.root.position.y += pelvis.yOffset * state.h;
}

function solveLegPair(
  rig: MmdRig,
  state: SkillState,
  plan: ReturnType<typeof planLegPose>,
  rootQuat: THREE.Quaternion,
): PoseFrameResult["legs"] {
  const results = [] as PoseFrameResult["legs"];
  const b = rig.bones;
  for (const side of [0, 1] as const) {
    const hipWorld = worldPos(b.thigh[side]);
    const shinWorld = worldPos(b.shin[side]);
    const footWorld = worldPos(b.foot[side]);
    const res = solveLegIK({
      side: side as FootIndex,
      h: state.h,
      upper: rig.rig.upper[side],
      lower: rig.rig.lower[side],
      hipWorld,
      shinWorld,
      footWorld,
      thighWorldQuat: worldQuat(b.thigh[side]),
      shinWorldQuat: worldQuat(b.shin[side]),
      footRestWorldQuat: rig.footRestWorldQuat[side],
      thighParentWorldQuat: worldQuat(b.thighParent[side]),
      footTargetWorld: plan.footTargets[side],
      rootQuat,
      kneeHintMix: DEFAULTS.kneeHintDefault,
      footTilt: plan.tilts[side],
      footYaw: plan.footYaws[side],
    });
    b.thigh[side].quaternion.copy(res.thighLocalQuat);
    b.shin[side].quaternion.copy(res.shinLocalQuat);
    b.foot[side].quaternion.copy(res.footLocalQuat);
    const achieved = worldPos(b.foot[side]);
    results.push({
      sole: rig.rig.sole[side],
      footWorld: [achieved.x, achieved.y, achieved.z],
      targetWorld: [
        plan.footTargets[side].x,
        plan.footTargets[side].y,
        plan.footTargets[side].z,
      ],
      plantYaw: plan.plantYaw[side],
      residual: res.residual,
    });
  }
  return results;
}

function applySpineLean(
  rig: MmdRig,
  state: SkillState,
  lean: ReturnType<typeof computeWalkLean>,
): void {
  const spine = rig.bones.spine;
  if (state.gait && (state.gait.amount > 0.02 || state.gait.turn > 0.02)) return;
  const head = rig.bones.head;
  const fromSpine = worldPos(head).sub(worldPos(spine)).normalize();
  const spineTarget = lean.spineTargetDir.clone();
  if (state.action && state.sample?.body) {
    const mix = clamp(finiteOr(state.action.mix, 0), 0, 1);
    if (mix > 0) spineTarget.lerp(state.sample.body, mix * DEFAULTS.stompSpineMix);
  }
  spineTarget.applyQuaternion(rig.root.quaternion).normalize();
  const spineDelta = new THREE.Quaternion().setFromUnitVectors(fromSpine, spineTarget);
  let desiredSpine = spineDelta.multiply(worldQuat(spine));
  if (WALK_BODY.spineTwist !== 0) {
    const twist = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      WALK_BODY.spineTwist,
    );
    desiredSpine = twist.multiply(desiredSpine);
  }
  const spineParent = spine.parent ?? rig.root;
  const localSpine = worldQuat(spineParent).invert().multiply(desiredSpine);
  SCRATCH_SPINE_EULER.setFromQuaternion(localSpine, "YXZ");
  SCRATCH_SPINE_EULER.y = 0;
  localSpine.setFromEuler(SCRATCH_SPINE_EULER);
  spine.quaternion.copy(localSpine);
}

function aimStompBone(
  rig: MmdRig,
  bone: THREE.Bone,
  child: THREE.Bone,
  dirWorld: THREE.Vector3,
  mix: number,
): void {
  const cur = worldPos(child).sub(worldPos(bone)).normalize();
  const target = cur.clone().lerp(dirWorld, mix).normalize();
  const delta = new THREE.Quaternion().setFromUnitVectors(cur, target);
  const desired = delta.multiply(worldQuat(bone));
  const parent = bone.parent ?? rig.root;
  bone.quaternion.copy(worldQuat(parent).invert().multiply(desired));
}

function applyStompSamplePose(
  rig: MmdRig,
  state: SkillState,
  dt: number,
  forceHead = false,
): void {
  const action = state.action;
  // branch-justification: ① 动作起始 0.2s 内从进入前捕获的本地四元数 slerp 到 rest（B2：避免 idle/walk/carry→action 单帧回 rest），之后纯 rest（sub-fix8 口径限定在过渡窗之后）；动作期仍不推 look 残值 ② 仅 action 非空执行
  if (action) {
    rig.stompLookPitch = STOMP_LOOK_IDLE_PITCH;
    rig.stompLookYaw = 0;
    if (rig.actionLookElapsed < 0) {
      rig.actionLookNeck.copy(rig.prevNeckQuat);
      rig.actionLookHead.copy(rig.prevHeadQuat);
      rig.actionLookElapsed = 0;
    }
    rig.actionLookElapsed = Math.min(STOMP_LOOK_ACTION_RAMP, rig.actionLookElapsed + dt);
    const u = STOMP_LOOK_ACTION_RAMP > 0 ? rig.actionLookElapsed / STOMP_LOOK_ACTION_RAMP : 1;
    if (u >= 1) {
      rig.stompLookWeight = 0;
    } else {
      rig.stompLookWeight = 1 - u;
      const restNeck = rig.restQuats.get(rig.bones.neck);
      if (restNeck) rig.bones.neck.quaternion.copy(rig.actionLookNeck).slerp(restNeck, u);
      const restHead = rig.restQuats.get(rig.bones.head);
      if (restHead) rig.bones.head.quaternion.copy(rig.actionLookHead).slerp(restHead, u);
    }
    rig.lookPrevNeck.copy(rig.bones.neck.quaternion);
    rig.lookPrevHead.copy(rig.bones.head.quaternion);
    rig.lookPrevReady = true;
    rig.walkLookTracking = false;
  } else {
    const wasAction = rig.actionLookElapsed >= 0;
    rig.actionLookElapsed = -1;
    if (wasAction) {
      rig.stompLookWeight = 0;
      rig.lookPrevNeck.copy(rig.prevNeckQuat);
      rig.lookPrevHead.copy(rig.prevHeadQuat);
      rig.lookPrevReady = true;
    }
    if (isWalking(state) && !forceHead) {
      rig.stompLookPitch = STOMP_LOOK_IDLE_PITCH;
      rig.stompLookYaw = 0;
      rig.stompLookWeight = 0;
      // branch-justification: ① walking 非 mech 路径：稳态直接保留 applySynergyChannels 的 walk 结果（与既有 oracle 一致），仅在进入 walking 的前 ~1.4s 从上一帧实际姿态 slerp 过渡到当前结果（B1 起步平滑）② 仅 isWalking && !forceHead 的提前返回路径
      const K = 1 - Math.exp(-dt * STOMP_LOOK_RETURN_RATE);
      if (!rig.walkLookTracking) {
        rig.walkLookNeck.copy(rig.prevNeckQuat);
        rig.walkLookHead.copy(rig.prevHeadQuat);
        rig.walkLookWeight = 0;
        rig.walkLookTracking = true;
      }
      rig.walkLookWeight += (1 - rig.walkLookWeight) * K;
      if (rig.walkLookWeight >= 0.999) rig.walkLookWeight = 1;
      if (rig.walkLookWeight < 1) {
        MECH_Q5.copy(rig.bones.neck.quaternion);
        rig.bones.neck.quaternion.copy(rig.walkLookNeck).slerp(MECH_Q5, rig.walkLookWeight);
        MECH_Q6.copy(rig.bones.head.quaternion);
        rig.bones.head.quaternion.copy(rig.walkLookHead).slerp(MECH_Q6, rig.walkLookWeight);
      }
      rig.lookPrevNeck.copy(rig.bones.neck.quaternion);
      rig.lookPrevHead.copy(rig.bones.head.quaternion);
      rig.lookPrevReady = true;
      return;
    }
    rig.walkLookTracking = false;
    // branch-justification: ① 动作结束→idle 用指数权重从 rest 平滑升到 idle look，同时把残留 look 值收敛到 STOMP_LOOK_IDLE_PITCH/0 ② 仅非动作、非普通行走路径（含 forceHead 过渡）执行
    const K = 1 - Math.exp(-dt * STOMP_LOOK_RETURN_RATE);
    rig.stompLookPitch += (STOMP_LOOK_IDLE_PITCH - rig.stompLookPitch) * K;
    rig.stompLookYaw += (0 - rig.stompLookYaw) * K;
    rig.stompLookWeight += (1 - rig.stompLookWeight) * K;
  }
  // branch-justification: ① 仅非动作期消费 look；动作起始过渡窗已在上方 slerp 到 rest ② 仅非动作执行
  if (!action) {
    const M0 = clamp(rig.stompLookPitch + 0.012 * Math.sin(state.time * 2.2), -0.49, 1.02);
    rig.root.updateMatrixWorld(true);
    const neck = rig.bones.neck;
    if (neck) {
      const neckDesired = new THREE.Quaternion()
        .setFromAxisAngle(STOMP_X_AXIS, 0.37 * M0)
        .multiply(worldQuat(neck));
      neck.quaternion.copy(worldQuat(neck.parent ?? rig.root).invert().multiply(neckDesired));
    }
    const head = rig.bones.head;
    const M1 = M0 * 0.63;
    const headDesired = new THREE.Quaternion().setFromAxisAngle(STOMP_X_AXIS, M1);
    headDesired.premultiply(
      new THREE.Quaternion().setFromAxisAngle(STOMP_Y_AXIS, rig.stompLookYaw),
    );
    headDesired.multiply(worldQuat(head));
    head.quaternion.copy(worldQuat(head.parent ?? rig.root).invert().multiply(headDesired));
    // branch-justification: ① 过渡期从上一帧 look 基准姿态按指数速率 slerp 到当前 look 目标，保证 walking/idle/mech 模式切换相邻 tick 连续（B1/B2）② 稳态（weight≥0.999）或首帧直写目标，与既有 idle 数值一致
    const K = 1 - Math.exp(-dt * STOMP_LOOK_RETURN_RATE);
    if (rig.lookPrevReady && rig.stompLookWeight < 0.999 && K < 1) {
      MECH_Q5.copy(rig.bones.neck.quaternion);
      rig.bones.neck.quaternion.copy(rig.lookPrevNeck).slerp(MECH_Q5, K);
      MECH_Q6.copy(rig.bones.head.quaternion);
      rig.bones.head.quaternion.copy(rig.lookPrevHead).slerp(MECH_Q6, K);
    }
    rig.lookPrevNeck.copy(rig.bones.neck.quaternion);
    rig.lookPrevHead.copy(rig.bones.head.quaternion);
    rig.lookPrevReady = true;
  }
  // interface: 踩踏头看向目标（当前禁用，留接入点）—— 将来看向目标时在 action 分支消费 stompLookPitch/stompLookYaw 写入 neck/head
  if (action && action.mix > 0 && state.sample) {
    const mix = clamp(action.mix, 0, 1);
    const sample = state.sample;
    for (const side of [0, 1] as const) {
      const armVec = side === 0 ? sample.larm : sample.rarm;
      const elbowVec = side === 0 ? sample.lelbow : sample.relbow;
      if (!armVec || !elbowVec) continue;
      const dirArm = armVec.clone().applyQuaternion(rig.root.quaternion).normalize();
      const dirElbow = elbowVec.clone().applyQuaternion(rig.root.quaternion).normalize();
      const upper = rig.bones.upperArm[side];
      const fore = rig.bones.foreArm[side];
      aimStompBone(rig, upper, fore, dirArm, mix);
      rig.root.updateMatrixWorld(true);
      aimStompBone(rig, fore, rig.bones.hand[side], dirElbow, mix);
      rig.root.updateMatrixWorld(true);
    }
  }
}

function oracleQuatOf(rig: MmdRig, bone: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  bone.getWorldQuaternion(out);
  out.premultiply(rig.normQuatInv);
  return out;
}

function oracleParentQuat(rig: MmdRig, bone: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  const parent = bone.parent ?? rig.root;
  return oracleQuatOf(rig, parent, out);
}

function oracleAim(
  rig: MmdRig,
  bone: THREE.Bone,
  child: THREE.Bone,
  targetOracleWorld: THREE.Vector3,
): void {
  child.getWorldPosition(MECH_V1);
  bone.getWorldPosition(MECH_V2);
  MECH_V1.sub(MECH_V2).normalize().applyQuaternion(rig.normQuatInv);
  MECH_V2.copy(targetOracleWorld).normalize();
  if (MECH_V1.lengthSq() < 1e-12 || MECH_V2.lengthSq() < 1e-12) return;
  MECH_Q1.setFromUnitVectors(MECH_V1, MECH_V2);
  oracleQuatOf(rig, bone, MECH_Q2);
  MECH_Q1.multiply(MECH_Q2);
  oracleParentQuat(rig, bone, MECH_Q3);
  MECH_Q3.invert().multiply(MECH_Q1);
  bone.quaternion.copy(MECH_Q3);
}

function resetMechBone(rig: MmdRig, bone: THREE.Bone): void {
  const rest = rig.restQuats.get(bone);
  if (rest) bone.quaternion.copy(rest);
}

function resetMechBones(rig: MmdRig): void {
  const b = rig.bones;
  resetMechBone(rig, b.spine);
  resetMechBone(rig, b.neck);
  resetMechBone(rig, b.head);
  for (const side of [0, 1] as const) {
    resetMechBone(rig, b.shoulder[side]);
    resetMechBone(rig, b.upperArm[side]);
    resetMechBone(rig, b.foreArm[side]);
    resetMechBone(rig, b.hand[side]);
    for (const fb of rig.fingerBones[side]) if (fb) resetMechBone(rig, fb);
  }
  rig.root.updateMatrixWorld(true);
}

function mechUp(
  rig: MmdRig,
  side: 0 | 1,
  m: Float32Array,
  blend: number,
  run: number,
  pt: number,
): void {
  const pb = rig.palmBind[side];
  if (!pb || blend < 0.001) return;
  const l = 27 + side * 12;
  const elbow = rig.bones.foreArm[side];
  const hand = rig.bones.hand[side];
  hand.getWorldPosition(MECH_V1);
  elbow.getWorldPosition(MECH_V2);
  MECH_V1.sub(MECH_V2).normalize().applyQuaternion(rig.normQuatInv);
  const moX = MECH_V1.x;
  const moY = MECH_V1.y;
  const moZ = MECH_V1.z;
  MECH_V3.fromArray(m, 21 + side * 3)
    .applyAxisAngle(MECH_X, pt)
    .applyQuaternion(rig.root.quaternion)
    .normalize();
  const t = lerpFloat(0.38, 0.6, run);
  MECH_V3.lerp(MECH_V1, t).normalize();
  MECH_V4.fromArray(m, l)
    .applyAxisAngle(MECH_X, pt)
    .applyQuaternion(rig.root.quaternion);
  MECH_V4.addScaledVector(MECH_V3, -MECH_V4.dot(MECH_V3)).normalize();
  if (MECH_V4.lengthSq() < 0.9 || MECH_V3.lengthSq() < 0.9) return;
  MECH_V5.crossVectors(MECH_V3, MECH_V4);
  MECH_MAT.makeBasis(MECH_V3, MECH_V4, MECH_V5);
  MECH_Q1.setFromRotationMatrix(MECH_MAT);
  MECH_Q2.copy(MECH_Q1).multiply(pb.offset);
  oracleQuatOf(rig, hand, MECH_Q3);
  MECH_Q4.copy(MECH_Q2).multiply(MECH_Q6.copy(MECH_Q3).invert());
  const c = MECH_Q4.x * moX + MECH_Q4.y * moY + MECH_Q4.z * moZ;
  const f = clamp(
    2 * Math.atan2(c * Math.sign(MECH_Q4.w), Math.abs(MECH_Q4.w)),
    -1.5,
    1.5,
  );
  MECH_Q4.setFromAxisAngle(MECH_V1, f * 0.61 * blend);
  if (blend !== 1) MECH_Q2.slerp(MECH_Q3, 1 - blend);
  oracleQuatOf(rig, elbow, MECH_Q5);
  MECH_Q5.premultiply(MECH_Q4);
  oracleParentQuat(rig, elbow, MECH_Q6);
  MECH_Q6.invert().multiply(MECH_Q5);
  elbow.quaternion.copy(MECH_Q6);
  oracleParentQuat(rig, hand, MECH_Q6);
  MECH_Q6.invert().multiply(MECH_Q2);
  hand.quaternion.copy(MECH_Q6);
  for (const j of pb.joints) {
    const x = m[l + 3 + j.i * 2 + Math.min(j.j, 1)] ?? 0;
    const v =
      j.i === 4
        ? clamp(x, 0.14, 0.6)
        : j.j === 0
          ? 0.11 + x * 0.79
          : j.j === 1
            ? 0.1 + x * 0.91
            : 0.045 + x * 0.42;
    MECH_Q7.setFromAxisAngle(j.local, clamp(v - j.bind, -0.8, 1.2) * blend);
    j.bone.quaternion.multiply(MECH_Q7);
  }
}

function applyWalkMechanisms(
  rig: MmdRig,
  state: SkillState,
  dt: number,
  lean: ReturnType<typeof computeWalkLean>,
): void {
  resetMechBones(rig);
  const b = rig.bones;
  const time = state.time;
  const m = rig.motion.current;
  const g = rig.motion.dizzy;
  const blend = 1 - g;
  const yDizzy = g * Math.sin(time * 5.6);
  const T = Math.sin(2 * time) * 0.008;
  const w = m[2] * blend;
  const x = m[4] * blend + yDizzy * 0.14;
  const gait = state.gait;
  if (b.spine) {
    MECH_V7.set(
      lean.walkLean.x * 0.23 + m[5] + yDizzy * 0.18,
      1,
      0.04 +
        T +
        lean.walkLean.z * 0.21 +
        m[6] * 0.57 +
        (0.14 + 0.035 * Math.cos(time * 6.7)) * g,
    );
    MECH_V7.applyQuaternion(rig.root.quaternion);
    oracleAim(rig, b.spine, b.head, MECH_V7);
    const U = x;
    if (U !== 0) {
      oracleQuatOf(rig, b.spine, MECH_Q1);
      MECH_Q2.setFromAxisAngle(MECH_Y, U);
      MECH_Q1.premultiply(MECH_Q2);
      oracleParentQuat(rig, b.spine, MECH_Q3);
      MECH_Q3.invert().multiply(MECH_Q1);
      b.spine.quaternion.copy(MECH_Q3);
    }
  }
  const glance = rig.motion.glance;
  const lookPoint = state.lookPoint ?? null;
  const action = state.action;
  const goal = action ? action.goal : lookPoint;
  const lookRes = stepLook(rig.look, {
    dt,
    time,
    yaw: state.yaw,
    h: state.h,
    pX: state.p.x,
    pY: state.p.y,
    pZ: state.p.z,
    gaitAmount: gait ? gait.amount : 0,
    glanceL: glance[0],
    isAction: !!action,
    isSample: !!state.sample,
    hasLookPoint: !!lookPoint,
    hasGoal: !!goal,
    goalX: goal ? goal.x : 0,
    goalY: goal ? goal.y : 0,
    goalZ: goal ? goal.z : 0,
    goalAi: false,
    aiFocus: false,
    lineup: false,
    stun: false,
    eye: rig.eye,
  });
  b.head.getWorldQuaternion(MECH_Q1);
  MECH_V1.copy(rig.bindLook).applyQuaternion(MECH_Q1);
  let M = clamp(
    lookRes.pitch +
      Math.asin(clamp(MECH_V1.y, -1, 1)) +
      0.012 * Math.sin(time * 2.2),
    -0.49,
    1.02,
  );
  const lookX = MECH_V6.copy(MECH_X).applyQuaternion(rig.root.quaternion).normalize();
  if (b.neck) {
    oracleQuatOf(rig, b.neck, MECH_Q1);
    MECH_Q2.setFromAxisAngle(lookX, 0.37 * M);
    MECH_Q1.premultiply(MECH_Q2);
    oracleParentQuat(rig, b.neck, MECH_Q3);
    MECH_Q3.invert().multiply(MECH_Q1);
    b.neck.quaternion.copy(MECH_Q3);
  }
  M *= 0.63;
  const jitter = Math.sin(time * 0.8) * 0.04;
  const C =
    (lookRes.yaw || 0) +
    jitter * (1 - glance[0]) +
    glance[1] -
    x * 0.79 +
    ((gait ? gait.turn : 0) * 0.22);
  oracleQuatOf(rig, b.head, MECH_Q1);
  MECH_Q2.setFromAxisAngle(lookX, M);
  MECH_Q3.setFromAxisAngle(MECH_Y, C);
  MECH_Q2.premultiply(MECH_Q3);
  MECH_Q1.premultiply(MECH_Q2);
  oracleParentQuat(rig, b.head, MECH_Q4);
  MECH_Q4.invert().multiply(MECH_Q1);
  b.head.quaternion.copy(MECH_Q4);
  const amount = gait ? gait.amount : 0;
  const turn = gait ? gait.turn : 0;
  const run = gait ? gait.run : 0;
  const I = Math.abs(turn);
  const S = amount * (1 - I);
  MECH_V1.set(0, 0, 1).applyQuaternion(rig.root.quaternion);
  MECH_V2.subVectors(state.feet[1], state.feet[0]);
  const E = MECH_V2.dot(MECH_V1) / state.h;
  const armWeight = (1 - I - S) * blend;
  for (const side of [0, 1] as const) {
    const H = side === 0 ? 1 : -1;
    const upper = b.upperArm[side];
    const fore = b.foreArm[side];
    const hand = b.hand[side];
    MECH_V3.fromArray(m, 7 + side * 6);
    MECH_V4.fromArray(m, 10 + side * 6);
    const pt = qpAdjustArm(MECH_V3, MECH_V4, H, run, S, E, armWeight);
    if (g > 0) {
      MECH_LOW1.set(H * 0.51, -0.78, 0.22 + yDizzy * 0.14);
      MECH_LOW2.set(-H * 0.35, 0.36 + yDizzy * 0.21, 0.8);
      MECH_V3.lerp(MECH_LOW1, g);
      MECH_V4.lerp(MECH_LOW2, g);
    }
    MECH_V5.copy(MECH_V3).applyQuaternion(rig.root.quaternion);
    oracleAim(rig, upper, fore, MECH_V5);
    MECH_V5.copy(MECH_V4).applyQuaternion(rig.root.quaternion);
    oracleAim(rig, fore, hand, MECH_V5);
    mechUp(rig, side, m, blend, run, pt);
  }
}

function lerpFloat(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function applyIdleBone(bone: THREE.Bone, x: number, y: number, z: number): void {
  if (x === 0 && y === 0 && z === 0) return;
  bone.quaternion.multiply(SCRATCH_IDLE_QUAT.setFromEuler(SCRATCH_IDLE_EULER.set(x, y, z)));
}

function applyIdle(rig: MmdRig, state: SkillState, dt: number): void {
  rig.idleWeight = updateIdleWeight(rig.idleWeight, dt, isIdleActive(state), DEFAULTS);
  const ch = fillIdleChannels(IDLE_CHANNELS, state.time, rig.idleWeight, DEFAULTS);
  const b = rig.bones;
  applyIdleBone(b.spine, ch.spinePitch, 0, ch.spineRoll);
  applyIdleBone(b.upperBody2, ch.upperBody2Pitch, ch.upperBody2Yaw, 0);
  // branch-justification: ① 踩踏动作期头/颈保持 rest（手测：头不歪）；idleWeight 从 1 淡出，动作首帧仍有残留 ② 仅动作期屏蔽 neck/head，其余 idle 通道不变
  if (!state.action) {
    applyIdleBone(b.neck, ch.neckPitch, 0, 0);
    applyIdleBone(b.head, ch.headPitch, ch.headYaw, 0);
  }
  applyIdleBone(b.shoulder[0], 0, 0, ch.shoulderL);
  applyIdleBone(b.shoulder[1], 0, 0, ch.shoulderR);
  applyIdleBone(b.upperArm[0], ch.upperArmL, 0, 0);
  applyIdleBone(b.upperArm[1], ch.upperArmR, 0, 0);
  applyIdleBone(b.foreArm[0], ch.foreArmL, 0, 0);
  applyIdleBone(b.foreArm[1], ch.foreArmR, 0, 0);
  applyIdleBone(b.hand[0], ch.handL, 0, 0);
  applyIdleBone(b.hand[1], ch.handR, 0, 0);
}

function applySkeletonRest(rig: MmdRig): void {
  for (const entry of rig.skeletonRest) {
    entry.bone.position.copy(entry.position);
    entry.bone.quaternion.copy(entry.quaternion);
  }
}

function updateRootWorld(rig: MmdRig): void {
  rig.root.updateMatrixWorld(true);
}

function resetBoneRestQuat(rig: MmdRig, bone: THREE.Bone): void {
  const rest = rig.restQuats.get(bone);
  if (rest) bone.quaternion.copy(rest);
  else bone.quaternion.identity();
}

function applyArmQuat(rig: MmdRig, bone: THREE.Bone, x: number, y: number, z: number): void {
  resetBoneRestQuat(rig, bone);
  if (x !== 0 || y !== 0 || z !== 0) {
    bone.quaternion.multiply(SCRATCH_ARM_QUAT.setFromEuler(SCRATCH_ARM_EULER.set(x, y, z)));
  }
}

function applyFingerQuats(rig: MmdRig, channels: ArmChannels): void {
  for (const side of [0, 1] as const) {
    const curls = side === 0 ? channels.fingersL : channels.fingersR;
    const bones = rig.fingerBones[side];
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i];
      const curl = curls[i] ?? 0;
      if (!bone) continue;
      bone.quaternion.setFromEuler(SCRATCH_ARM_EULER.set(0, curl, 0));
    }
  }
}

function applyArmPose(rig: MmdRig, channels: ArmChannels): void {
  const b = rig.bones;
  const sh = [channels.shoulderL, channels.shoulderR] as const;
  const ua = [channels.upperArmL, channels.upperArmR] as const;
  const fa = [channels.foreArmL, channels.foreArmR] as const;
  const hd = [channels.handL, channels.handR] as const;
  for (const side of [0, 1] as const) {
    applyArmQuat(rig, b.shoulder[side], sh[side].x, sh[side].y, sh[side].z);
    applyArmQuat(rig, b.upperArm[side], ua[side].x, ua[side].y, ua[side].z);
    applyArmQuat(rig, b.foreArm[side], fa[side].x, fa[side].y, fa[side].z);
    applyArmQuat(rig, b.hand[side], hd[side].x, hd[side].y, hd[side].z);
  }
  applyFingerQuats(rig, channels);
}

function applyBasePose(rig: MmdRig): void {
  fillBasePose(ARM_CHANNELS, DEFAULTS);
  applyArmPose(rig, ARM_CHANNELS);
}

function applyArmSwing(rig: MmdRig, state: SkillState, dt: number): void {
  const gait = state.gait;
  if (gait) {
    if (rig.armTrackPhase) {
      const raw = gait.phase - rig.armLastGaitPhase;
      const d = raw - Math.round(raw);
      if (gait.amount >= rig.armAmount) {
        rig.armAmount = gait.amount;
        rig.armPhase = (rig.armPhase + d + 1) % 1;
      } else {
        rig.armAmount = Math.max(gait.amount, rig.armAmount - DEFAULTS.armSwingFadeRate * dt);
      }
    } else {
      rig.armTrackPhase = true;
      rig.armAmount = gait.amount;
      rig.armPhase = gait.phase;
    }
    rig.armLastGaitPhase = gait.phase;
  } else {
    rig.armTrackPhase = false;
    rig.armAmount = 0;
    rig.armPhase = 0;
  }
  if (rig.armAmount < 1e-4) rig.armAmount = 0;
}

function applyArmFingers(rig: MmdRig): void {
  applyFingerQuats(rig, ARM_CHANNELS);
}

function applyIdleFingers(rig: MmdRig, state: SkillState): void {
  const weight = Math.max(0, Math.min(1, rig.idleWeight));
  if (weight <= 0) return;
  sampleIdleFingerQuats(IDLE_FINGER_DATA, state.time);
  for (const side of ARM_SIDES) {
    const bones = rig.fingerBones[side];
    const offset = side * IDLE_FINGER_BONE_COUNT * IDLE_FINGER_KEYS;
    for (let i = 0; i < bones.length; i += 1) {
      const bone = bones[i];
      if (!bone) continue;
      const base = offset + i * IDLE_FINGER_KEYS;
      SCRATCH_ARM_QUAT.set(
        IDLE_FINGER_DATA[base],
        IDLE_FINGER_DATA[base + 1],
        IDLE_FINGER_DATA[base + 2],
        IDLE_FINGER_DATA[base + 3],
      );
      if (weight >= 1) bone.quaternion.copy(SCRATCH_ARM_QUAT);
      else bone.quaternion.slerp(SCRATCH_ARM_QUAT, weight);
    }
  }
}

function applySideFingers(rig: MmdRig, side: 0 | 1, curl: number): void {
  const sign = side === 0 ? 1 : -1;
  const bones = rig.fingerBones[side];
  for (let i = 0; i < bones.length; i += 1) {
    const bone = bones[i];
    if (!bone) continue;
    const seg = i % 3;
    const isThumb = i < 3;
    const tipScale = !isThumb && seg === 2 ? DEFAULTS.fingerTipRatio : 1;
    bone.quaternion.setFromEuler(SCRATCH_ARM_EULER.set(0, sign * curl * tipScale, 0));
  }
}

function applyGrabFingers(rig: MmdRig, side: 0 | 1, ease: number): void {
  const sign = side === 0 ? 1 : -1;
  const bones = rig.fingerBones[side];
  const target = DEFAULTS.grabFingerCurl;
  for (let i = 0; i < bones.length; i += 1) {
    const bone = bones[i];
    if (!bone) continue;
    if (ease <= 0) continue;
    SCRATCH_ARM_QUAT.copy(bone.quaternion);
    const seg = i % 3;
    const isThumb = i < 3;
    const tipScale = !isThumb && seg === 2 ? DEFAULTS.fingerTipRatio : 1;
    GRAB_FINGER_QUAT.setFromEuler(SCRATCH_ARM_EULER.set(0, sign * target * tipScale, 0));
    if (ease >= 1) bone.quaternion.copy(GRAB_FINGER_QUAT);
    else blendQuat(bone.quaternion, SCRATCH_ARM_QUAT, GRAB_FINGER_QUAT, ease);
  }
}

function solveAndApplyArm(
  rig: MmdRig,
  state: SkillState,
  side: 0 | 1,
  wristTargetWorld: THREE.Vector3,
  desiredHandWorldQuat: THREE.Quaternion,
): number {
  const b = rig.bones;
  const h = state.h > 1e-9 ? state.h : DEFAULTS.height;
  b.upperArm[side].getWorldPosition(SV1);
  b.foreArm[side].getWorldPosition(SV2);
  b.upperArm[side].getWorldQuaternion(SQ1);
  b.foreArm[side].getWorldQuaternion(SQ2);
  SQ3.identity();
  b.upperArm[side].parent?.getWorldQuaternion(SQ3);
  fkHandWorldInto(rig, side, SV3);
  const upperWorldLen = SV1.distanceTo(SV2);
  const lowerWorldLen = SV2.distanceTo(SV3);
  ARM_IK_INPUT.h = h;
  ARM_IK_INPUT.side = side;
  ARM_IK_INPUT.upper = upperWorldLen / h;
  ARM_IK_INPUT.lower = lowerWorldLen / h;
  ARM_IK_INPUT.shoulderWorld.copy(SV1);
  ARM_IK_INPUT.elbowWorld.copy(SV2);
  ARM_IK_INPUT.handWorld.copy(SV3);
  ARM_IK_INPUT.targetWorld.copy(wristTargetWorld);
  ARM_IK_INPUT.elbowHint.copy(SV2).sub(SV1);
  ARM_IK_INPUT.upperWorldQuat.copy(SQ1);
  ARM_IK_INPUT.lowerWorldQuat.copy(SQ2);
  ARM_IK_INPUT.upperParentWorldQuat.copy(SQ3);
  ARM_IK_INPUT.lowerParentWorldQuat.identity();
  b.foreArm[side].parent?.getWorldQuaternion(ARM_IK_INPUT.lowerParentWorldQuat);
  solveArmIK(ARM_IK_INPUT, ARM_IK_OUT);
  if (!ARM_IK_OUT.valid) return ARM_IK_OUT.residual;

  b.upperArm[side].quaternion.copy(ARM_IK_OUT.upperLocalQuat);
  rig.root.updateMatrixWorld(true);
  SQ4.identity();
  b.foreArm[side].parent?.getWorldQuaternion(SQ4);
  SQ4.invert().multiply(ARM_IK_OUT.foreArmWorldQuat);
  b.foreArm[side].quaternion.copy(SQ4);
  rig.root.updateMatrixWorld(true);
  b.foreArm[side].getWorldQuaternion(SQ5);
  SQ5.invert().multiply(desiredHandWorldQuat);
  b.hand[side].quaternion.copy(SQ5);
  return ARM_IK_OUT.residual;
}

function applyHandGrab(rig: MmdRig, state: SkillState): void {
  const grab = state.grab;
  if (!grab.active) {
    rig.grabResidual = 0;
    return;
  }
  const side: 0 | 1 = grab.side === "left" ? 0 : 1;
  GRAB_IN.t = grab.t;
  GRAB_IN.x = grab.targetX;
  GRAB_IN.y = grab.targetY;
  GRAB_IN.z = grab.targetZ;
  GRAB_IN.side = grab.side;
  fillHandGrabTarget(GRAB_OUT, GRAB_IN, DEFAULTS);
  fkHandWorldInto(rig, side, SV1);
  rig.bones.hand[side].getWorldQuaternion(SQ1);
  rig.grabTargetWorldQuat.copy(SQ1);
  const ease = Math.max(0, Math.min(1, Number.isFinite(grab.ease) ? grab.ease : 0));
  SV7.set(GRAB_OUT.target.x, GRAB_OUT.target.y, GRAB_OUT.target.z);
  const b = rig.bones;
  GRAB_FK_UPPER.copy(b.upperArm[side].quaternion);
  GRAB_FK_FORE.copy(b.foreArm[side].quaternion);
  GRAB_FK_HAND.copy(b.hand[side].quaternion);
  rig.grabResidual = solveAndApplyArm(rig, state, side, SV7, rig.grabTargetWorldQuat);
  if (ease < 1) {
    SQI_UPPER.copy(b.upperArm[side].quaternion);
    SQI_FORE.copy(b.foreArm[side].quaternion);
    SQI_HAND.copy(b.hand[side].quaternion);
    blendQuat(b.upperArm[side].quaternion, GRAB_FK_UPPER, SQI_UPPER, ease);
    blendQuat(b.foreArm[side].quaternion, GRAB_FK_FORE, SQI_FORE, ease);
    blendQuat(b.hand[side].quaternion, GRAB_FK_HAND, SQI_HAND, ease);
    rig.root.updateMatrixWorld(true);
  }
  applyGrabFingers(rig, side, ease);
}

function applyPalmSlam(rig: MmdRig, state: SkillState): void {
  const slam = state.slam;
  if (!slam.active) {
    rig.slamResidual = 0;
    return;
  }
  const side: 0 | 1 = slam.side === "left" ? 0 : 1;
  const b = rig.bones;
  const h = state.h;
  const weightRaw = Number.isFinite(slam.ikWeight) ? slam.ikWeight : 1;
  const weight = Math.max(0, Math.min(1, weightRaw));
  if (!rig.slamArmCaptured) {
    rig.slamArmCaptured = true;
    rig.slamArmSide = side;
    rig.slamArmUpper.copy(b.upperArm[side].quaternion);
    rig.slamArmFore.copy(b.foreArm[side].quaternion);
    rig.slamArmHand.copy(b.hand[side].quaternion);
    const captureBones = rig.fingerBones[side];
    for (let i = 0; i < captureBones.length && i < rig.slamArmFingers.length; i += 1) {
      const bone = captureBones[i];
      if (bone) rig.slamArmFingers[i].copy(bone.quaternion);
    }
  }
  if (weight <= 1e-9) {
    rig.slamResidual = 0;
    return;
  }

  const fingerBones = rig.fingerBones[side];
  applySideFingers(rig, side, slam.fingerCurl);
  rig.root.updateMatrixWorld(true);
  for (let i = 0; i < fingerBones.length && i < FINGER_IK_Q.length; i += 1) {
    const bone = fingerBones[i];
    if (bone) FINGER_IK_Q[i].copy(bone.quaternion);
  }

  b.upperArm[side].getWorldPosition(SV1);
  b.foreArm[side].getWorldPosition(SV2);
  fkHandWorldInto(rig, side, SV3);
  b.hand[side].getWorldQuaternion(SQ1);
  SV4.set(0, 0, 0);
  const tip = rig.fingerBones[side][8];
  if (tip) {
    tip.getWorldPosition(SV5);
    SV4.copy(SV5).sub(SV3).applyQuaternion(SQ2.copy(SQ1).invert());
  }
  SV6.copy(rig.palmNormalLocal[side]).applyQuaternion(SQ1);
  if (SV6.lengthSq() < 1e-12) SV6.set(0, -1, 0);
  else SV6.normalize();

  PALM_SLAM_IN.h = h;
  PALM_SLAM_IN.x = slam.targetX;
  PALM_SLAM_IN.z = slam.targetZ;
  PALM_SLAM_IN.side = slam.side;
  PALM_SLAM_IN.phase = slam.phase;
  PALM_SLAM_IN.phaseT = 1;
  PALM_SLAM_IN.lift = slam.lift;
  PALM_SLAM_IN.palmNormalWorld = SV6;
  PALM_SLAM_IN.handWorldQuat = SQ1;
  PALM_SLAM_IN.shoulderWorld = SV1;
  PALM_SLAM_IN.wristOffset = undefined;
  fillPalmSlam(PALM_SLAM_OUT, PALM_SLAM_IN, DEFAULTS);
  if (!PALM_SLAM_OUT.active) {
    rig.slamResidual = 0;
    return;
  }
  SV7.copy(SV4).applyQuaternion(PALM_SLAM_OUT.handWorldQuat).multiplyScalar(0.5);
  PALM_SLAM_IN.wristOffset = SV7;
  fillPalmSlam(PALM_SLAM_OUT, PALM_SLAM_IN, DEFAULTS);

  rig.slamResidual = solveAndApplyArm(
    rig,
    state,
    side,
    PALM_SLAM_OUT.target,
    PALM_SLAM_OUT.handWorldQuat,
  );
  if (weight < 1) {
    SQI_UPPER.copy(b.upperArm[side].quaternion);
    SQI_FORE.copy(b.foreArm[side].quaternion);
    SQI_HAND.copy(b.hand[side].quaternion);
    blendQuat(b.upperArm[side].quaternion, rig.slamArmUpper, SQI_UPPER, weight);
    blendQuat(b.foreArm[side].quaternion, rig.slamArmFore, SQI_FORE, weight);
    blendQuat(b.hand[side].quaternion, rig.slamArmHand, SQI_HAND, weight);
    for (let i = 0; i < fingerBones.length && i < FINGER_IK_Q.length; i += 1) {
      const bone = fingerBones[i];
      if (bone && i < rig.slamArmFingers.length) {
        bone.quaternion.slerpQuaternions(rig.slamArmFingers[i], FINGER_IK_Q[i], weight);
      }
    }
    rig.root.updateMatrixWorld(true);
  }
}

function restoreSlamCapture(rig: MmdRig): void {
  const hadArm = rig.slamArmCaptured;
  const hadSynergy = rig.slamSynergyCaptured;
  if (!hadArm && !hadSynergy) return;
  const b = rig.bones;
  if (hadArm) {
    const side = rig.slamArmSide;
    b.upperArm[side].quaternion.copy(rig.slamArmUpper);
    b.foreArm[side].quaternion.copy(rig.slamArmFore);
    b.hand[side].quaternion.copy(rig.slamArmHand);
    const fingerBones = rig.fingerBones[side];
    for (let i = 0; i < fingerBones.length && i < rig.slamArmFingers.length; i += 1) {
      const bone = fingerBones[i];
      if (bone) bone.quaternion.copy(rig.slamArmFingers[i]);
    }
  }
  if (hadSynergy) {
    for (let i = 0; i < rig.slamSynergyBones.length && i < rig.slamArmSynergy.length; i += 1) {
      rig.slamSynergyBones[i].quaternion.copy(rig.slamArmSynergy[i]);
    }
    rig.slamSynergyCaptured = false;
  }
  clearSlamCapture(rig);
  rig.root.updateMatrixWorld(true);
}

export function palmWorldPosition(rig: MmdRig, side: 0 | 1): [number, number, number] {
  rig.bones.hand[side].getWorldPosition(SV1);
  const tip = rig.fingerBones[side][8];
  if (tip) {
    tip.getWorldPosition(SV2);
    SV1.add(SV2).multiplyScalar(0.5);
  }
  return [SV1.x, SV1.y, SV1.z];
}

const CRAWL_TARGETS = createCrawlTargets();
const CRAWL_CAPTURE_Q: THREE.Quaternion[] = [
  new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(),
  new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(),
];
const CRAWL_SCRATCH_EULER = new THREE.Euler();
const CRAWL_SCRATCH_QUAT = new THREE.Quaternion();
const CRAWL_TARGET = new THREE.Vector3();
const CRAWL_HAND_POS = new THREE.Vector3();
const CRAWL_WRIST_POS = new THREE.Vector3();

function applyCrawlBonePitch(rig: MmdRig, bone: THREE.Bone, angle: number, weight: number): void {
  if (weight <= 1e-6 || Math.abs(angle) <= 1e-9) return;
  CRAWL_SCRATCH_QUAT.setFromEuler(CRAWL_SCRATCH_EULER.set(angle * weight, 0, 0));
  bone.quaternion.premultiply(CRAWL_SCRATCH_QUAT);
  rig.root.updateMatrixWorld(true);
}

function applyCrawlHands(rig: MmdRig, state: SkillState, weight: number): number {
  if (weight <= 1e-6) return 0;
  crawlTargets(state, CRAWL_TARGETS);
  const b = rig.bones;
  const targets: [THREE.Vector3, THREE.Vector3] = [CRAWL_TARGETS.handL, CRAWL_TARGETS.handR];
  let residual = 0;
  for (const side of [0, 1] as const) {
    CRAWL_CAPTURE_Q[side * 3].copy(b.upperArm[side].quaternion);
    CRAWL_CAPTURE_Q[side * 3 + 1].copy(b.foreArm[side].quaternion);
    CRAWL_CAPTURE_Q[side * 3 + 2].copy(b.hand[side].quaternion);
    const desiredQ = rig.bones.hand[side].getWorldQuaternion(SCRATCH_ARM_QUAT);
    rig.bones.hand[side].getWorldPosition(CRAWL_HAND_POS);
    fkHandWorldInto(rig, side, CRAWL_WRIST_POS);
    CRAWL_TARGET.copy(targets[side]).sub(CRAWL_WRIST_POS).add(CRAWL_HAND_POS);
    const res = solveAndApplyArm(rig, state, side, CRAWL_TARGET, desiredQ);
    residual = Math.max(residual, res);
    if (weight < 1) {
      SQI_UPPER.copy(b.upperArm[side].quaternion);
      SQI_FORE.copy(b.foreArm[side].quaternion);
      SQI_HAND.copy(b.hand[side].quaternion);
      blendQuat(b.upperArm[side].quaternion, CRAWL_CAPTURE_Q[side * 3], SQI_UPPER, weight);
      blendQuat(b.foreArm[side].quaternion, CRAWL_CAPTURE_Q[side * 3 + 1], SQI_FORE, weight);
      blendQuat(b.hand[side].quaternion, CRAWL_CAPTURE_Q[side * 3 + 2], SQI_HAND, weight);
    }
    rig.root.updateMatrixWorld(true);
  }
  return residual;
}

export function poseRig(rig: MmdRig, state: SkillState, dt: number): PoseFrameResult {
  const root = rig.root;
  rig.prevNeckQuat.copy(rig.bones.neck.quaternion);
  rig.prevHeadQuat.copy(rig.bones.head.quaternion);
  if (rig.slamArmCaptured || rig.slamSynergyCaptured) restoreSlamCapture(rig);
  clearSlamCapture(rig);
  applySkeletonRest(rig);
  const crawlW = crawlWeight(state.stance);
  if (crawlW > 1e-6) crawlTargets(state, CRAWL_TARGETS);
  resetPoseRoot(rig, state);
  const motionAdvanced = !rig.motion.hasTime || rig.motion.time !== state.time;
  if (motionAdvanced) {
    tickMotionState(
      rig.motion,
      {
        gait: state.gait,
        walk: state.walk,
        action: state.action,
        sample: state.sample,
        lookPoint: state.lookPoint ?? null,
        aiFocus: null,
        stun: false,
      },
      dt,
      state.time,
      false,
    );
  }
  const { walking, lean } = applyWalkLean(rig, state, dt);
  applyWalkBody(rig, state, walking);
  if (crawlW > 1e-6) {
    crawlTargets(state, CRAWL_TARGETS);
    applyCrawlBonePitch(rig, rig.bones.hips, CRAWL_TARGETS.hipsPitch, crawlW);
  }
  const plan = planLegPose({
    h: state.h,
    p: state.p,
    yaw: state.yaw,
    feet: state.feet,
    last: state.last,
    twist: state.twist,
    tilt: state.tilt,
    gait: state.gait,
    dt,
    sole: rig.rig.sole,
    plantYaw: rig.plantYaw,
    walking,
  });
  if (crawlW > 1e-6) {
    for (const side of [0, 1] as const) {
      const target = side === 0 ? CRAWL_TARGETS.footL : CRAWL_TARGETS.footR;
      plan.footTargets[side].x += (target.x - plan.footTargets[side].x) * crawlW;
      plan.footTargets[side].y += (target.y + rig.rig.sole[side] * state.h - plan.footTargets[side].y) * crawlW;
      plan.footTargets[side].z += (target.z - plan.footTargets[side].z) * crawlW;
    }
  }
  if (crawlW > 1e-6) rig.root.position.y -= CRAWL_TARGETS.rootDrop * crawlW;
  if (crawlW < 0.999) solvePelvisHeightPass(rig, state, plan.footTargets);
  const rootQuat = SCRATCH_ROOT_QUAT.setFromEuler(
    SCRATCH_ROOT_EULER.set(0, state.yaw + Math.PI, 0),
  );
  const results = solveLegPair(rig, state, plan, rootQuat);
  applyBasePose(rig);
  updateRootWorld(rig);
  applySpineLean(rig, state, lean);
  if (crawlW > 1e-6) {
    applyCrawlBonePitch(rig, rig.bones.spine, CRAWL_TARGETS.spinePitch, crawlW);
  }
  applyArmSwing(rig, state, dt);
  const mechActive =
    motionAdvanced &&
    walking &&
    crawlW <= 1e-6 &&
    !state.action &&
    !state.sample &&
    state.gait !== null &&
    state.gait.amount > 0.02 &&
    !state.grab.active &&
    !state.slam.active;
  if (mechActive) {
    if (rig.mechLookWeight <= 0) {
      rig.mechLookNeck.copy(rig.prevNeckQuat);
      rig.mechLookHead.copy(rig.prevHeadQuat);
    }
    applyWalkMechanisms(rig, state, dt, lean);
    const mechK = 1 - Math.exp(-dt * STOMP_LOOK_RETURN_RATE);
    rig.mechLookWeight += (1 - rig.mechLookWeight) * mechK;
    if (rig.mechLookWeight >= 0.999) rig.mechLookWeight = 1;
    // branch-justification: ① B1 进入 mech（action→walk / idle→walk）时从进入前捕获的本地四元数按权重 slerp 到走路 look，避免单帧跳变 ② 仅 mechActive 且过渡未完成时执行
    if (rig.mechLookWeight < 1) {
      MECH_Q5.copy(rig.bones.neck.quaternion);
      rig.bones.neck.quaternion.copy(rig.mechLookNeck).slerp(MECH_Q5, rig.mechLookWeight);
      MECH_Q6.copy(rig.bones.head.quaternion);
      rig.bones.head.quaternion.copy(rig.mechLookHead).slerp(MECH_Q6, rig.mechLookWeight);
    }
    rig.idleWeight = updateIdleWeight(rig.idleWeight, dt, isIdleActive(state), DEFAULTS);
    rig.stompLookPitch = STOMP_LOOK_IDLE_PITCH;
    rig.stompLookYaw = 0;
    rig.stompLookWeight = 1;
    rig.headCarryNeck.copy(rig.bones.neck.quaternion);
    rig.headCarryHead.copy(rig.bones.head.quaternion);
    rig.headCarryWeight = 1;
    rig.lookPrevNeck.copy(rig.bones.neck.quaternion);
    rig.lookPrevHead.copy(rig.bones.head.quaternion);
    rig.lookPrevReady = true;
    rig.walkLookTracking = true;
    rig.walkLookWeight = 1;
  } else {
    if (motionAdvanced) rig.mechLookWeight = 0;
    const carryEligible =
      state.gait !== null &&
      state.gait.amount <= 0.02 &&
      !state.action &&
      !state.sample &&
      !state.grab.active &&
      !state.slam.active &&
      crawlW <= 1e-6;
    const carry = carryEligible && rig.headCarryWeight > 0;
    if (state.action) {
      applySynergyChannels(
        rig,
        SYNERGY_OUT,
        finiteOr(state.action.i, 1) === 0,
        ACTION_SYNERGY_MASK,
        true,
      );
    } else {
      applySynergyChannels(rig, SYNERGY_OUT, false, WALK_SYNERGY_MASK, true);
    }
    applyStompSamplePose(rig, state, dt, carry);
    applyIdle(rig, state, dt);
    if (carry) {
      const toTarget = 1 - rig.headCarryWeight;
      if (toTarget > 0) {
        MECH_Q1.copy(rig.bones.neck.quaternion);
        rig.bones.neck.quaternion.copy(rig.headCarryNeck).slerp(MECH_Q1, toTarget);
        MECH_Q2.copy(rig.bones.head.quaternion);
        rig.bones.head.quaternion.copy(rig.headCarryHead).slerp(MECH_Q2, toTarget);
      } else {
        rig.bones.neck.quaternion.copy(rig.headCarryNeck);
        rig.bones.head.quaternion.copy(rig.headCarryHead);
      }
      rig.lookPrevNeck.copy(rig.bones.neck.quaternion);
      rig.lookPrevHead.copy(rig.bones.head.quaternion);
      rig.lookPrevReady = true;
      rig.headCarryWeight *= Math.exp(-dt * WALK_HEAD_CARRY_RATE);
      if (rig.headCarryWeight < 0.001) rig.headCarryWeight = 0;
    } else if (!carryEligible && motionAdvanced) {
      rig.headCarryWeight = 0;
    }
    applyArmFingers(rig);
    applyIdleFingers(rig, state);
  }
  if (crawlW > 1e-6) applyCrawlHands(rig, state, crawlW);
  root.updateMatrixWorld(true);
  // D26 superseded: grab/slam 为内部历史状态机保留分支（公共面已从 barrel 摘除；契约见 report C1-fix）
  if (state.grab.active) {
    applyHandGrab(rig, state);
  } else {
    rig.grabResidual = 0;
  }
  if (state.slam.active) {
    applySlamSynergy(rig, state);
    applyPalmSlam(rig, state);
  } else if (rig.slamArmCaptured || rig.slamSynergyCaptured) {
    restoreSlamCapture(rig);
  }
  rig.slamResidual = state.slam.active ? rig.slamResidual : 0;
  syncArmTargets(rig);
  root.updateMatrixWorld(true);
  applySpring(rig, dt);
  applyGrants(rig);
  root.updateMatrixWorld(true);
  applyMorphs(rig, state);
  rig.plantYaw = [plan.plantYaw[0], plan.plantYaw[1]];
  return {
    legs: results,
    rootScale: root.scale.x,
    rootPos: [root.position.x, root.position.y, root.position.z],
    walkLean: [rig.walkLean.x, rig.walkLean.y, rig.walkLean.z],
    idleWeight: rig.idleWeight,
  };
}
