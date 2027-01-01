import type { JoystickManager, JoystickManagerOptions } from "nipplejs";
import {
  DEFAULTS,
  PlayerState,
  SkillState,
  TouchAxis,
  lookDragScale,
  playerKeyDown,
  playerKeyUp,
  playerPointerLook,
  playerPress,
  playerRelease,
  playerSpecial,
  playerToggleStep,
  stepStickLook,
} from "../ik";

declare const require: (id: string) => unknown;

interface NippleJs {
  create(options: JoystickManagerOptions): JoystickManager;
}

function loadNipplejs(): NippleJs {
  const raw = require("nipplejs") as NippleJs & { default?: NippleJs };
  return raw.default ?? raw;
}

const SKILL_LABELS = ["重踏", "旋碾", "三连踏", "高抬腿", "跳踩"];

export const TOUCH_PAD_HTML = `
  <button data-act="menu" aria-label="游戏菜单"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14m8-14v14" stroke-width="4"/></svg></button>
  <div class="padLive">
    <div data-act="stick"><span></span></div>
    <div class="padActions">
      <button data-act="special">招式</button>
      <button data-act="mode"></button>
      <button data-act="jump"></button>
      <button data-act="left">左脚</button>
      <button data-act="right">右脚</button>
      <button data-act="grind">碾压</button>
      <button data-act="primary"></button>
    </div>
    <div class="padSkills" hidden>
      ${SKILL_LABELS.map((label, i) => `<button data-act="skill${i}">${label}</button>`).join("")}
    </div>
  </div>
`;

export interface TouchEnv {
  maxTouchPoints: number;
  coarse: boolean;
  userAgent: string;
  platform: string;
  force?: boolean;
}

function readTouchEnv(): TouchEnv {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const search = typeof location !== "undefined" ? location.search : "";
  return {
    maxTouchPoints: nav ? nav.maxTouchPoints : 0,
    coarse: typeof matchMedia === "function" ? matchMedia("(pointer: coarse)").matches : false,
    userAgent: nav ? nav.userAgent : "",
    platform: nav ? nav.platform : "",
    force: /[?&]touch=1(?:&|$)/.test(search),
  };
}

export function isTouchDevice(env?: TouchEnv): boolean {
  const e = env ?? readTouchEnv();
  // branch-justification: ?touch=1 仅桌面调试强开触屏 pad（原版无此入口，已在报告登记）
  if (e.force) return true;
  return (
    e.maxTouchPoints > 0 &&
    (e.coarse ||
      /Android|iPhone|iPad|iPod/i.test(e.userAgent) ||
      e.platform === "MacIntel")
  );
}

export function touchKeyForAction(action: string): string | null {
  // branch-justification: ①原版 K3 data-act→键盘键映射逐键枚举（31748-31755）②各 act 键位不同且是原版固定表，配置化=更易偏离原版（非兵种/动作名）
  if (action === "jump") return "Space";
  // branch-justification: ①原版 K3 left→KeyR（31748-31755）②act 枚举固定映射，配置化无收益且偏离原版
  if (action === "left") return "KeyR";
  // branch-justification: ①原版 K3 right→KeyE（31748-31755）②act 枚举固定映射，配置化无收益且偏离原版
  if (action === "right") return "KeyE";
  // branch-justification: ①原版 K3 grind→ControlLeft（31748-31755）②act 枚举固定映射，配置化无收益且偏离原版
  if (action === "grind") return "ControlLeft";
  return null;
}

export function touchSkillIndex(action: string): number | null {
  if (!action.startsWith("skill")) return null;
  const n = Number(action.slice(5));
  return Number.isInteger(n) && n >= 0 && n <= 4 ? n : null;
}

export interface TouchPadLabels {
  role: "giant" | "step";
  primary: string;
  mode: string;
  jump: string;
  stickAria: string;
  stickText: string;
}

export function touchPadLabels(player: PlayerState): TouchPadLabels {
  // branch-justification: demo 无 tiny 模式，故 role 仅 giant/step（原版 v() arena.js:31852-31874 的 tiny 分支不搬）
  const step = player.step;
  return {
    role: step ? "step" : "giant",
    primary: "蓄力",
    mode: step ? "3P" : "G 模式",
    jump: "跳踩",
    stickAria: step ? "拖脚" : "移动摇杆",
    stickText: step ? "拖脚" : "移动",
  };
}

export interface TouchActionResult {
  state: SkillState;
  handled: boolean;
  message?: string;
}

export function touchDown(
  state: SkillState,
  player: PlayerState,
  action: string,
): TouchActionResult {
  // branch-justification: ①原版 primary 按下走 press(0) 蓄力语义（31942-31960）②不是兵种/动作名，而是 touchPad data-act 枚举固定分支
  if (action === "primary") {
    const r = playerPress(state, player, 0);
    return { state: r.state, handled: true };
  }
  // branch-justification: ①原版 mode 按钮切 G/3P 模式（31947-31950）②touchPad data-act 枚举固定分支，不可配置化
  if (action === "mode") {
    const r = playerToggleStep(state, player);
    return { state: r.state, handled: true, message: r.message };
  }
  const skill = touchSkillIndex(action);
  if (skill !== null) {
    const r = playerSpecial(state, player, skill);
    return { state: r.state, handled: true };
  }
  const key = touchKeyForAction(action);
  if (key) {
    const r = playerKeyDown(state, player, key);
    // branch-justification: 原版 grind 按住保留 ControlLeft，其余按钮轻点后清键（arena.js:31973-31977）
    if (action !== "grind") playerKeyUp(player, key);
    return { state: r.state, handled: true };
  }
  return { state, handled: false };
}

export function touchUp(
  state: SkillState,
  player: PlayerState,
  action: string,
): { state: SkillState; released: boolean } {
  // branch-justification: ①原版 primary 松开走 release 蓄力落地（31918-31960）②data-act 枚举逐分支释放语义不同，不可配置化
  if (action === "primary") {
    const r = playerRelease(state, player);
    return { state: r.state, released: r.released };
  }
  // branch-justification: ①原版 grind 松手删除 ControlLeft（31918-31960）②data-act 枚举逐分支释放语义不同，不可配置化
  if (action === "grind") {
    playerKeyUp(player, "ControlLeft");
  }
  // branch-justification: ①原版 stick 松手清 axis 并删临时 ShiftLeft（31815-31821）②data-act 枚举逐分支释放语义不同，不可配置化
  if (action === "stick") {
    player.touchAxis.x = 0;
    player.touchAxis.z = 0;
    player.touchAxis.run = false;
    // branch-justification: 原版摇杆松手清掉临时 ShiftLeft（arena.js:31815-31821 y()）；step 外无 ShiftLeft 可删、无副作用，无条件清以免 step 拖动中按 G 退出残留
    playerKeyUp(player, "ShiftLeft");
  }
  return { state, released: false };
}

export interface NippleVector {
  x: number;
  y: number;
}

export function nippleVectorToTouchAxis(v: NippleVector): TouchAxis {
  // branch-justification: 原版 touchAxis 符号 x=横向右、z=前进（29161-29169 / 31897-31914）；nipplejs vector.x 右正、vector.y 上正
  return { x: v.x, z: v.y, run: false };
}

export function applyNippleVector(
  state: SkillState,
  player: PlayerState,
  v: NippleVector,
  radiusPx: number,
  lookScale: number,
): SkillState {
  // branch-justification: 原版 step 模式摇杆拖脚而非平移（31897-31914）；非 step 写 touchAxis（nipplejs move vector 无死区，差异已登记 report §1/§7）
  if (player.step) {
    return stepStickLook(
      state,
      player,
      v.x * radiusPx * lookScale,
      -v.y * radiusPx * lookScale,
    );
  }
  const axis = nippleVectorToTouchAxis(v);
  player.touchAxis.x = axis.x;
  player.touchAxis.z = axis.z;
  player.touchAxis.run = axis.run;
  return state;
}

export function touchLook(
  state: SkillState,
  player: PlayerState,
  dx: number,
  dy: number,
  scale: number,
): boolean {
  // branch-justification: 原版 step 模式空白拖动先临时删 ShiftLeft 走镜头再恢复（arena.js:31875-31881 z()）
  const shiftHeld = player.step && player.keys.delete("ShiftLeft");
  const ok = playerPointerLook(state, player, dx * scale, dy * scale);
  if (shiftHeld) player.keys.add("ShiftLeft");
  return ok;
}

export interface TouchPadHost {
  isReady(): boolean;
  isIkMode(): boolean;
  getState(): SkillState;
  setState(state: SkillState): void;
  getPlayer(): PlayerState;
  onModeToggle(): void;
}

export interface TouchPadHandle {
  element: HTMLElement | null;
  sync(): void;
  clear(): void;
  setVisible(visible: boolean): void;
  dispose(): number;
}

interface PointerRec {
  action: string;
  x: number;
  y: number;
  element: HTMLElement | null;
  cx?: number;
  cy?: number;
  r?: number;
}

const NOOP_HANDLE: TouchPadHandle = {
  element: null,
  sync: () => {},
  clear: () => {},
  setVisible: () => {},
  dispose: () => 0,
};

export function releaseTouchAction(
  host: Pick<TouchPadHost, "getState" | "setState" | "getPlayer">,
  action: string,
): void {
  const r = touchUp(host.getState(), host.getPlayer(), action);
  host.setState(r.state);
}

export function createTouchPad(host: TouchPadHost): TouchPadHandle {
  // branch-justification: 原版仅触屏设备创建 #touchPad（Te，arena.js:31737-31749）；PC 保持不出现
  if (!isTouchDevice()) return NOOP_HANDLE;
  // branch-justification: ①重复调用只建一次（brief B2-4 必查项 1）②已存在 #touchPad 直接跳过，避免追加第二个 DOM 与重复注册监听
  if (document.getElementById("touchPad")) return NOOP_HANDLE;

  const listeners: Array<{
    target: EventTarget;
    type: string;
    fn: EventListener;
    options?: AddEventListenerOptions;
  }> = [];
  const add = <E extends Event = Event>(
    target: EventTarget,
    type: string,
    fn: (ev: E) => void,
    options?: AddEventListenerOptions,
  ): void => {
    const listener = fn as EventListener;
    target.addEventListener(type, listener, options);
    listeners.push({ target, type, fn: listener, options });
  };
  let disposed = false;

  document.documentElement.classList.add("touch");
  const preventGesture = (ev: Event): void => {
    if (!host.isIkMode()) return;
    if (ev.cancelable) ev.preventDefault();
  };
  for (const name of ["gesturestart", "gesturechange"]) {
    add(document, name, preventGesture, { passive: false });
  }

  const root = document.createElement("section");
  root.id = "touchPad";
  root.innerHTML = TOUCH_PAD_HTML;
  document.body.appendChild(root);

  const actEl = (name: string): HTMLElement =>
    root.querySelector(`[data-act="${name}"]`) as HTMLElement;
  const stick = actEl("stick");
  stick.style.width = `${DEFAULTS.touchStickSize}px`;
  stick.style.height = `${DEFAULTS.touchStickSize}px`;
  const stickLabel = stick.lastElementChild as HTMLElement;
  const skills = root.querySelector(".padSkills") as HTMLElement;
  const primaryBtn = actEl("primary");
  const modeBtn = actEl("mode");
  const jumpBtn = actEl("jump");
  const pointers = new Map<number, PointerRec>();

  function sync(): void {
    const labels = touchPadLabels(host.getPlayer());
    // branch-justification: 原版 role 变化时清指针（arena.js:31855-31856）；仅模式切换进入
    if (labels.role !== root.dataset.role) clear();
    root.dataset.role = labels.role;
    primaryBtn.textContent = labels.primary;
    modeBtn.textContent = labels.mode;
    jumpBtn.textContent = labels.jump;
    stick.setAttribute("aria-label", labels.stickAria);
    stickLabel.textContent = labels.stickText;
  }

  function findAction(action: string): PointerRec | undefined {
    for (const rec of pointers.values()) if (rec.action === action) return rec;
    return undefined;
  }

  function resetStickVisual(player: PlayerState): void {
    touchUp(host.getState(), player, "stick");
  }

  function releasePointer(pointerId: number): void {
    const rec = pointers.get(pointerId);
    if (!rec) return;
    pointers.delete(pointerId);
    if (rec.element) rec.element.classList.remove("held");
    const player = host.getPlayer();
    // branch-justification: ①原版 touchPad pointerup 释放语义按 data-act 枚举值逐分支：stick→清 axis、primary→release、grind→ControlLeft keyup（arena.js:31918-31960 实值）②不能配置化：各 act 的释放动作不同、表驱动=更易偏离原版
    if (rec.action === "stick") {
      resetStickVisual(player);
    // branch-justification: ①原版 primary 松开走 release 并写回 state（31918-31960）②data-act 枚举释放语义各异，表驱动更易偏离原版
    } else if (rec.action === "primary") {
      releaseTouchAction(host, "primary");
    // branch-justification: ①原版 grind 松开删 ControlLeft（31918-31960）②data-act 枚举释放语义各异，表驱动更易偏离原版
    } else if (rec.action === "grind") {
      releaseTouchAction(host, "grind");
    }
  }

  function clear(): void {
    for (const id of Array.from(pointers.keys())) releasePointer(id);
    resetStickVisual(host.getPlayer());
    skills.hidden = true;
  }

  const nipplejs = loadNipplejs();
  const manager = nipplejs.create({
    zone: stick,
    mode: "static",
    position: { left: "50%", top: "50%" },
    size: DEFAULTS.touchStickSize,
    color: "rgba(190, 215, 255, 0.55)",
    threshold: DEFAULTS.touchStickThreshold,
    fadeTime: 150,
    restJoystick: true,
    restOpacity: 0.45,
    shape: "circle",
    dynamicPage: true,
  });
  const stickHandle = manager.get(0);
  stickHandle.on("move", (_evt, data) => {
    if (!host.isReady() || !host.isIkMode()) return;
    const scale = lookDragScale(window.innerWidth, window.innerHeight);
    const state = applyNippleVector(
      host.getState(),
      host.getPlayer(),
      data.vector,
      DEFAULTS.touchStickSize / 2,
      scale,
    );
    host.setState(state);
  });
  stickHandle.on("end", () => {
    if (!host.isIkMode()) return;
    resetStickVisual(host.getPlayer());
  });

  add<PointerEvent>(root, "pointerdown", (ev) => {
    if (!host.isReady() || !host.isIkMode()) return;
    const targetEl =
      ev.target instanceof Element
        ? (ev.target.closest("[data-act]") as HTMLElement | null)
        : null;
    const action = targetEl?.dataset.act ?? "look";
    // branch-justification: demo 无暂停菜单，menu 按钮按原版保留但点击无效（arena.js:31920-31925）
    if (action === "menu") return;
    // branch-justification: 摇杆区由 nipplejs 独占（zone=stick），根 pointer 逻辑不介入
    if (action === "stick") return;
    ev.preventDefault();
    const player = host.getPlayer();
    // branch-justification: 原版第二指 look 转 pinch 缩放（arena.js:31936-31938）；demo 无缩放，忽略重复 look
    if (action === "look" && !player.step && findAction("look")) return;
    if (findAction(action)) return;
    if (targetEl && (targetEl.hidden || targetEl.closest("[hidden]"))) return;
    // branch-justification: ①原版 mode 按钮先清指针再 toggleStep（31947-31950）②touchPad data-act 枚举固定分支，不可配置化
    if (action === "mode") {
      clear();
      host.onModeToggle();
      sync();
      return;
    }
    // branch-justification: ①原版 special 按钮切换 padSkills 显隐（31951-31954）②touchPad data-act 枚举固定分支，不可配置化
    if (action === "special") {
      skills.hidden = !skills.hidden;
      return;
    }
    const skill = touchSkillIndex(action);
    if (skill !== null) {
      skills.hidden = true;
      const r = touchDown(host.getState(), player, action);
      host.setState(r.state);
      return;
    }
    skills.hidden = true;
    const rec: PointerRec = {
      action,
      x: ev.clientX,
      y: ev.clientY,
      element: targetEl,
    };
    // branch-justification: 合成事件无真实指针捕获，同原版 isTrusted 守卫（arena.js:31943）
    if (ev.isTrusted && typeof root.setPointerCapture === "function") {
      try {
        root.setPointerCapture(ev.pointerId);
      } catch {}
    }
    pointers.set(ev.pointerId, rec);
    if (targetEl) targetEl.classList.add("held");
    const r = touchDown(host.getState(), player, action);
    if (r.handled) host.setState(r.state);
  });

  add<PointerEvent>(root, "pointermove", (ev) => {
    const rec = pointers.get(ev.pointerId);
    if (!rec || !host.isReady() || !host.isIkMode()) return;
    const x = ev.clientX;
    const y = ev.clientY;
    // branch-justification: ①原版 look 空白拖动与 primary 按住拖动均转镜头，look 优先时 primary 不重复转（31964-31980）②data-act 枚举拖动语义不同，不可配置化
    if (rec.action === "look" || (rec.action === "primary" && !findAction("look"))) {
      const scale = lookDragScale(window.innerWidth, window.innerHeight);
      touchLook(host.getState(), host.getPlayer(), x - rec.x, y - rec.y, scale);
    }
    rec.x = x;
    rec.y = y;
  });

  const endPointer = (ev: Event): void => {
    if (!host.isIkMode()) return;
    const pe = ev as PointerEvent;
    // branch-justification: ①原版 pointerup/cancel/lostpointercapture 统一清理，lost 仅处理本 pad 捕获（arena.js:31918-31960）②DOM 事件类型枚举固定，不可配置化
    if (pe.type === "lostpointercapture" && pe.target !== root) return;
    releasePointer(pe.pointerId);
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    add(root, type, endPointer);
  }
  add(root, "contextmenu", (ev) => {
    if (!host.isIkMode()) return;
    ev.preventDefault();
  });
  add(document, "visibilitychange", () => {
    if (!host.isIkMode()) return;
    if (document.hidden) clear();
  });
  const onLifecycle = (): void => {
    if (!host.isIkMode()) return;
    clear();
  };
  for (const type of ["orientationchange", "blur", "pagehide"]) {
    add(window, type, onLifecycle);
  }

  function setVisible(visible: boolean): void {
    root.hidden = !visible;
    root.style.display = visible ? "" : "none";
    if (!visible) clear();
  }

  function dispose(): number {
    if (disposed) return 0;
    disposed = true;
    clear();
    const removed = listeners.length + 2;
    for (const rec of listeners) {
      rec.target.removeEventListener(rec.type, rec.fn, rec.options);
    }
    listeners.length = 0;
    manager.destroy();
    root.remove();
    document.documentElement.classList.remove("touch");
    return removed;
  }

  sync();
  return { element: root, sync, clear, setVisible, dispose };
}
