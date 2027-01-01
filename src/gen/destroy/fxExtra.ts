/**
 * Vendor fx extras (`Sk` sparkles / `kk` wrecks / `pw` comets / `Uu` guide) — minimal
 * stubs for Phase 3a.
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split pretty L12771 `pw`, L13963 `Uu`, L15393 `kk`, L15478 `Sk`.
 *
 * 说明（brief 口径）：「building 链路弱相关」——这些效果只由 ped/car/tide 触发
 * （冲击炮、车辆、行人），本 demo 的 building 破坏链路不产生 ped/car 部件；此处只保留
 * Rk 构造/clear/tick 需要的接口形状与空实现，视觉与粒子行为留待后续 feat 按需移植。
 */
// branch-justification: ①桩只暴露 vendor 方法名（emit/add/launch/aim/tick/clear），
// 不引入 kind 分支；②本轮范围明确只做 building 链路，完整移植登记为后续项。
import { Group, Object3D, Vector3 } from "three";

export class Sparkles {
  scene: unknown;
  items: unknown[] = [];
  constructor(scene?: unknown) {
    this.scene = scene;
  }
  emit(_part: unknown): void {}
  tick(_dt: number): void {}
  clear(): void {
    this.items.length = 0;
  }
}

export class Wrecks {
  scene: unknown;
  active: unknown[] = [];
  pool: unknown[] = [];
  constructor(scene?: unknown) {
    this.scene = scene;
  }
  add(_tank: unknown, _burst?: unknown): void {}
  pose(_entry: unknown, _t: number): void {}
  tick(_dt: number): void {}
  clear(): void {
    this.active.length = 0;
  }
}

export class Comets {
  scene: unknown;
  audio: unknown;
  shots: unknown[] = [];
  t = 0;
  constructor(scene?: unknown, audio?: unknown) {
    this.scene = scene;
    this.audio = audio;
  }
  launch(_from: Vector3, _to: Vector3, _opts?: unknown): void {}
  finish(_shot: unknown): void {}
  stop(_shot?: unknown): void {}
  cancel(): void {
    this.shots.length = 0;
  }
  path(_shot: unknown, _t?: number): unknown {
    return null;
  }
  tick(_dt: number): void {
    this.t += _dt;
  }
  burst(_shot: unknown): void {}
  dispose(): void {}
  clear(): void {
    this.shots.length = 0;
  }
}

/** Vendor `Uu` (target guide / footprints); Rk only toggles visibility & refs soles[1]. */
export class Guide extends Group {
  ring?: Object3D;
  soles: Object3D[];
  constructor() {
    super();
    this.name = "guide-stub";
    this.visible = false;
    this.soles = [new Object3D(), new Object3D()];
    this.add(this.soles[0], this.soles[1]);
  }
  aim(_pos: unknown, _yaw?: any, _size?: any, _visible?: any, _danger?: any, _alpha?: any, _power?: any, _left?: any, _right?: any): void {
    this.visible = true;
  }
}
