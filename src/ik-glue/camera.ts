import { PerspectiveCamera, Vector3 } from "three";
import { F0, gi, lerp, Qi, smoothstep } from "../ik/math";
import { DEFAULTS } from "../ik/params";
import type { PlayerState } from "../ik/player";
import type { HitEvent, SkillState } from "../ik/skill-state";

const UP = new Vector3(0, 1, 0);

export interface FollowCameraState {
  follow: Vector3;
  zoom: number;
  linger: number;
  weight: number;
  charge: number;
  initialized: boolean;
}

export function createFollowCameraState(): FollowCameraState {
  return {
    follow: new Vector3(0, 0, 0),
    zoom: 1,
    linger: 0,
    weight: 0,
    charge: 0,
    initialized: false,
  };
}

export function resetFollowCamera(cam: FollowCameraState, p: Vector3): void {
  cam.follow.copy(p);
  cam.zoom = 1;
  cam.linger = 0;
  cam.weight = 0;
  cam.charge = 0;
  cam.initialized = true;
}

export function notifyHitCamera(
  cam: FollowCameraState,
  events: HitEvent[],
  step: boolean,
): void {
  if (step) return;
  if (events.some((e) => e.power > DEFAULTS.impactLingerPower)) {
    cam.linger = DEFAULTS.impactLinger;
  }
}

export function updateFollowCamera(
  view: PerspectiveCamera,
  state: SkillState,
  player: PlayerState,
  cam: FollowCameraState,
  dt: number,
): void {
  if (!cam.initialized) resetFollowCamera(cam, state.p);
  const h = state.h;
  const fov = player.step ? DEFAULTS.stepFov : DEFAULTS.thirdFov;
  if (view.fov !== fov) {
    view.fov = fov;
    view.updateProjectionMatrix();
  }
  view.rotation.order = "YXZ";
  view.rotation.set(player.pitch, player.yaw, 0);

  if (player.step) {
    const action = state.action;
    view.position.copy(state.p);
    // branch-justification: ① 原版 cameraPose step 分支仅在 action.type==="charge" 时混合 base 与 charge 位移/俯仰修正（arena.js:29384-29404）② 仅 charge 类型存在 rig.charge 语义
    if (action && action.type === "charge") {
      if (!action.held) cam.charge *= Math.exp(-dt * DEFAULTS.stepChargeDecay);
      else cam.charge = 1;
      const c = F0(player.yaw);
      const u = Math.max(0, c.dot(state.p) - c.dot(action.base)) * cam.charge;
      view.position.lerp(action.base, cam.charge).addScaledVector(c, u);
      if (player.pitch < 0) {
        const pE = (player.eye || DEFAULTS.eye) * h;
        view.rotation.x = Math.max(
          DEFAULTS.stepPitchMin,
          -Math.atan2(pE, pE / Math.tan(-player.pitch) - u),
        );
      }
    }
    view.position
      .addScaledVector(UP, (player.eye || DEFAULTS.eye) * h)
      .addScaledVector(F0(player.yaw), DEFAULTS.stepCamForward * h);
    view.position.y = Math.max(DEFAULTS.thirdCamMinY, view.position.y);
    return;
  }

  cam.follow.lerp(state.p, dt ? Qi(15, dt) : 1);
  cam.zoom = lerp(cam.zoom, 1, dt ? Qi(11, dt) : 1);
  cam.linger = Math.max(0, cam.linger - dt);
  const power = state.action ? smoothstep(state.action.power, 0.26, 0.78) : 0;
  const target = Math.max(power, smoothstep(cam.linger, 0, 0.65)) * DEFAULTS.impactCamera;
  cam.weight = lerp(cam.weight, target, Qi(target > cam.weight ? 5 : 3.55, dt));
  const u = cam.weight;
  view.rotation.x = Math.max(
    -DEFAULTS.thirdCamPitchFloor,
    player.pitch - DEFAULTS.thirdCamPitchBias * u,
  );
  const pos = cam.follow
    .clone()
    .addScaledVector(
      UP,
      Math.max(DEFAULTS.thirdCamMinHeight, h * (DEFAULTS.thirdCamHeightBase - DEFAULTS.thirdCamHeightDrop * u)),
    )
    .addScaledVector(gi(player.yaw), (DEFAULTS.thirdCamSideBase + DEFAULTS.thirdCamSideGain * u) * h)
    .addScaledVector(F0(player.yaw), DEFAULTS.thirdCamSideBase * h * u);
  const dir = view.getWorldDirection(new Vector3()).multiplyScalar(-h * DEFAULTS.thirdCamDist * cam.zoom);
  view.position.copy(pos).add(dir);
  if (view.rotation.x > 0 && cam.zoom < 1) {
    view.position.y -= h * DEFAULTS.thirdCamDist * (1 - cam.zoom) * Math.sin(view.rotation.x);
  }
  view.position.y = Math.max(DEFAULTS.thirdCamMinY, view.position.y);
}
