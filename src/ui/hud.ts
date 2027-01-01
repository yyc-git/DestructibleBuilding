import { DISTRICT_LABELS, type District } from "../core/layout";

export interface UiHandlers {
  onZoomIn(): void;
  onZoomOut(): void;
  onStyleCycle(): void;
  onReset(): void;
  onFastMove(): void;
  onApplyParams?(style: string, seed: string): void;
  onToggleIkMode(): void;
  onIkSkill(name: "stomp" | "jump" | "charge"): void;
  onIkRelease(): void;
  onToggleStep(): void;
  onIkSpecial(index: number): void;
  onWalkHoldStart(): void;
  onWalkHoldStop(): void;
  onSetStance(target: "crawl" | "stand"): void;
  onSetExpression(name: string): void;
  isIkMode(): boolean;
}

const KEY_LEFT = new Set(["KeyA", "ArrowLeft"]);
const KEY_RIGHT = new Set(["KeyD", "ArrowRight"]);
const KEY_UP = new Set(["KeyW", "ArrowUp"]);
const KEY_DOWN = new Set(["KeyS", "ArrowDown"]);

export class Ui {
  private readonly keys = new Set<string>();
  private readonly cleanups: Array<{ run: () => void; listeners: number }> = [];
  private readonly statusEl: HTMLElement | null;
  private readonly hudEl: HTMLElement | null;
  private readonly buttons: HTMLButtonElement[] = [];
  private readonly zoomInBtn: HTMLButtonElement | null;
  private readonly zoomOutBtn: HTMLButtonElement | null;
  private readonly styleBtn: HTMLButtonElement | null;
  private readonly resetBtn: HTMLButtonElement | null;
  private readonly fastMoveBtn: HTMLButtonElement | null;
  private readonly styleSelect: HTMLSelectElement | null;
  private readonly seedInput: HTMLInputElement | null;
  private readonly applyParamsBtn: HTMLButtonElement | null;
  private readonly ikModeBtn: HTMLButtonElement | null;

  constructor(handlers: UiHandlers) {
    this.statusEl = document.getElementById("status");
    this.hudEl = document.getElementById("demo-hud");
    const btn = (id: string): HTMLButtonElement | null =>
      document.getElementById(id) as HTMLButtonElement | null;
    this.zoomInBtn = btn("zoom-in");
    this.zoomOutBtn = btn("zoom-out");
    this.styleBtn = btn("style-cycle");
    this.resetBtn = btn("reset");
    this.fastMoveBtn = btn("fast-move");
    this.styleSelect = document.getElementById("param-style") as HTMLSelectElement | null;
    this.seedInput = document.getElementById("param-seed") as HTMLInputElement | null;
    this.applyParamsBtn = document.getElementById("param-apply") as HTMLButtonElement | null;
    this.ikModeBtn = btn("ik-mode");
    const allIds = [
      "zoom-in",
      "zoom-out",
      "style-cycle",
      "reset",
      "fast-move",
      "ik-mode",
      "ik-stomp",
      "ik-jump",
      "ik-charge",
      "ik-release",
      "ik-step",
      "ik-special-0",
      "ik-special-1",
      "ik-special-2",
      "ik-special-3",
      "ik-special-4",
      "walk-hold-go",
      "walk-hold-stop",
      "stance-crawl",
      "stance-stand",
      "expr-neutral",
      "expr-smile",
      "expr-blush",
    ];
    for (const id of allIds) {
      const el = btn(id);
      if (el) this.buttons.push(el);
    }
    this.bindClick(this.zoomInBtn, handlers.onZoomIn);
    this.bindClick(this.zoomOutBtn, handlers.onZoomOut);
    this.bindClick(this.styleBtn, handlers.onStyleCycle);
    this.bindClick(this.resetBtn, handlers.onReset);
    this.bindClick(this.fastMoveBtn, handlers.onFastMove);
    this.bindClick(this.applyParamsBtn, () => {
      handlers.onApplyParams?.(this.styleSelect?.value ?? "", this.seedInput?.value ?? "");
    });
    this.bindClick(this.ikModeBtn, handlers.onToggleIkMode);
    this.bindClick(btn("ik-stomp"), () => handlers.onIkSkill("stomp"));
    this.bindClick(btn("ik-jump"), () => handlers.onIkSkill("jump"));
    this.bindClick(btn("ik-charge"), () => handlers.onIkSkill("charge"));
    this.bindClick(btn("ik-release"), handlers.onIkRelease);
    this.bindClick(btn("ik-step"), handlers.onToggleStep);
    for (let i = 0; i < 5; i += 1) {
      this.bindClick(btn(`ik-special-${i}`), () => handlers.onIkSpecial(i));
    }
    this.bindClick(btn("walk-hold-go"), handlers.onWalkHoldStart);
    this.bindClick(btn("walk-hold-stop"), handlers.onWalkHoldStop);
    this.bindClick(btn("stance-crawl"), () => handlers.onSetStance("crawl"));
    this.bindClick(btn("stance-stand"), () => handlers.onSetStance("stand"));
    this.bindClick(btn("expr-neutral"), () => handlers.onSetExpression("neutral"));
    this.bindClick(btn("expr-smile"), () => handlers.onSetExpression("smile"));
    this.bindClick(btn("expr-blush"), () => handlers.onSetExpression("blush"));

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.code === "KeyT") {
        if (ev.repeat) return;
        handlers.onToggleIkMode();
        return;
      }
      if (handlers.isIkMode()) return;
      if (ev.code === "KeyQ") {
        handlers.onZoomOut();
        return;
      }
      if (ev.code === "KeyE") {
        handlers.onZoomIn();
        return;
      }
      if (
        KEY_LEFT.has(ev.code) ||
        KEY_RIGHT.has(ev.code) ||
        KEY_UP.has(ev.code) ||
        KEY_DOWN.has(ev.code)
      ) {
        this.keys.add(ev.code);
        if (ev.code.startsWith("Arrow")) ev.preventDefault();
      }
    };
    const onKeyUp = (ev: KeyboardEvent) => {
      this.keys.delete(ev.code);
    };
    const onBlur = () => this.keys.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    this.cleanups.push({
      run: () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
      },
      listeners: 3,
    });
  }

  private bindClick(el: HTMLButtonElement | null, fn: () => void): void {
    if (!el) return;
    const listener = () => fn();
    el.addEventListener("click", listener);
    this.cleanups.push({
      run: () => el.removeEventListener("click", listener),
      listeners: 1,
    });
  }

  keyboardInput(): { x: number; z: number } {
    let x = 0;
    let z = 0;
    for (const code of this.keys) {
      if (KEY_LEFT.has(code)) x -= 1;
      if (KEY_RIGHT.has(code)) x += 1;
      if (KEY_UP.has(code)) z -= 1;
      if (KEY_DOWN.has(code)) z += 1;
    }
    const len = Math.hypot(x, z);
    if (len <= 1e-9) return { x: 0, z: 0 };
    return { x: x / len, z: z / len };
  }

  clearKeys(): void {
    this.keys.clear();
  }

  setButtons(state: {
    ready: boolean;
    transitioning: boolean;
    style: District;
    fastMove: boolean;
    ikMode: boolean;
  }): void {
    const locked = !state.ready || state.transitioning;
    for (const b of this.buttons) b.disabled = locked;
    if (this.styleBtn) this.styleBtn.textContent = `建筑风格：${DISTRICT_LABELS[state.style]}`;
    if (this.fastMoveBtn) {
      this.fastMoveBtn.textContent = state.fastMove ? "快速移动 ×10：开" : "快速移动 ×10：关";
    }
    if (this.ikModeBtn) {
      this.ikModeBtn.textContent = state.ikMode ? "IK 技能模式：开" : "IK 技能模式：关";
    }
  }

  setParamControls(style: string, seed: number): void {
    if (this.styleSelect) this.styleSelect.value = style;
    if (this.seedInput) this.seedInput.value = String(seed);
  }

  setStatus(text: string): void {
    if (this.statusEl) this.statusEl.textContent = text;
  }

  setHudText(text: string): void {
    if (this.hudEl) this.hudEl.textContent = text;
  }

  dispose(): number {
    this.keys.clear();
    let removed = 0;
    for (const cleanup of this.cleanups) {
      try {
        cleanup.run();
      } catch {
        /* ignore */
      }
      removed += cleanup.listeners;
    }
    this.cleanups.length = 0;
    return removed;
  }
}
