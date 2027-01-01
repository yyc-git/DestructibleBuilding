/** arch v2 B：Stats（v2 同构 8 项 + DOM 叠层 4Hz 门控 + FPS 500ms 滑窗）。 */

export interface StatsNumbers {
  drawCalls: number;
  triangles: number;
  lines: number;
  points: number;
  geometries: number;
  textures: number;
  programs: number;
}

export interface FrameStats extends StatsNumbers {
  fps: number;
  sampledAtMs: number;
  sampleHz: 4;
}

export const STATS_SAMPLE_HZ = 4;
export const STATS_DOM_INTERVAL_MS = 250;
export const STATS_OVERLAY_ID = "stats-overlay";
export const FPS_WINDOW_MS = 500;

export interface StatsElementLike {
  id: string;
  textContent: string | null;
  style: Record<string, string>;
  remove?(): void;
}

export interface StatsDocumentLike {
  createElement(tag: string): StatsElementLike;
  body: { appendChild(el: StatsElementLike): void; removeChild?(el: StatsElementLike): void } | null;
}

export interface StatsOverlayOptions {
  document?: StatsDocumentLike | null;
}

const EMPTY_STYLE = (): Record<string, string> => ({
  position: "fixed",
  right: "10px",
  top: "10px",
  zIndex: "20",
  font: "11px/1.45 monospace",
  color: "#d9e6f7",
  background: "rgba(14, 18, 26, 0.78)",
  padding: "6px 8px",
  borderRadius: "6px",
  pointerEvents: "none",
  whiteSpace: "pre",
  textAlign: "left",
});

function resolveDocument(options?: StatsOverlayOptions): StatsDocumentLike | null {
  if (options && options.document !== undefined) return options.document;
  const g = globalThis as unknown as { document?: StatsDocumentLike };
  return g.document ?? null;
}

export function formatStatsText(stats: FrameStats): string {
  return [
    "== Memory ==",
    `Programs: ${stats.programs}`,
    `Geometries: ${stats.geometries}`,
    `Textures: ${stats.textures}`,
    "== Render ==",
    `DrawCalls: ${stats.drawCalls}`,
    `Triangles: ${stats.triangles}`,
    `Lines: ${stats.lines}`,
    `Points: ${stats.points}`,
    "== Frame ==",
    `FPS: ${stats.fps}`,
  ].join("\n");
}

export class StatsOverlay {
  readonly element: StatsElementLike;
  private readonly doc: StatsDocumentLike | null;
  private lastDomAtMs = Number.NEGATIVE_INFINITY;
  private domWrites = 0;

  constructor(options?: StatsOverlayOptions) {
    const doc = resolveDocument(options);
    this.doc = doc;
    let el: StatsElementLike;
    if (doc) {
      el = doc.createElement("div");
    } else {
      el = { id: "", textContent: null, style: {} };
    }
    el.id = STATS_OVERLAY_ID;
    const style = EMPTY_STYLE();
    for (const key of Object.keys(style)) el.style[key] = style[key];
    el.textContent = "";
    if (doc && doc.body) doc.body.appendChild(el);
    this.element = el;
  }

  /** 写 DOM 受 250ms 门控（4Hz）；返回本次是否写入。首帧立即写，后续按 250ms 节流。 */
  update(stats: FrameStats, nowMs: number): boolean {
    if (this.domWrites > 0 && nowMs - this.lastDomAtMs < STATS_DOM_INTERVAL_MS) {
      return false;
    }
    this.element.textContent = formatStatsText(stats);
    this.lastDomAtMs = nowMs;
    this.domWrites += 1;
    return true;
  }

  get domWriteCount(): number {
    return this.domWrites;
  }

  get lastUpdateMs(): number {
    return Number.isFinite(this.lastDomAtMs) ? this.lastDomAtMs : 0;
  }

  dispose(): void {
    const el = this.element;
    try {
      if (this.doc && this.doc.body && typeof this.doc.body.removeChild === "function") {
        this.doc.body.removeChild(el);
      } else if (typeof el.remove === "function") {
        el.remove();
      }
    } catch {
      /* ignore */
    }
  }
}

/** 500ms 滑动窗口 FPS（rAF / performance.now 时间戳；首次采样也返回 >0）。 */
export class FpsWindow {
  private readonly samples: number[] = [];
  private lastFps = 1;

  constructor(
    private readonly windowMs: number = FPS_WINDOW_MS,
    private readonly capacity: number = 64,
  ) {}

  sample(nowMs: number): number {
    this.samples.push(nowMs);
    const cutoff = nowMs - this.windowMs;
    let drop = 0;
    while (drop < this.samples.length - 1 && this.samples[drop] < cutoff) drop += 1;
    if (drop > 0) this.samples.splice(0, drop);
    if (this.samples.length > this.capacity) {
      this.samples.splice(0, this.samples.length - this.capacity);
    }
    const n = this.samples.length;
    if (n >= 2) {
      const span = this.samples[n - 1] - this.samples[0];
      if (span > 0) {
        const fps = ((n - 1) * 1000) / span;
        if (Number.isFinite(fps) && fps > 0) this.lastFps = fps;
      }
    }
    return this.lastFps;
  }

  get fps(): number {
    return this.lastFps;
  }

  reset(): void {
    this.samples.length = 0;
    this.lastFps = 1;
  }
}

export interface RendererInfoLike {
  render: { calls: number; triangles: number; lines: number; points: number };
  memory: { geometries: number; textures: number };
  programs?: { length: number } | null;
}

/** 单 renderer info + fps → 字段契约（camelCase，sampleHz=4）。 */
export function combineRendererStats(
  info: RendererInfoLike,
  fps: number,
  nowMs: number,
): FrameStats {
  return {
    drawCalls: info.render.calls,
    triangles: info.render.triangles,
    lines: info.render.lines,
    points: info.render.points,
    geometries: info.memory.geometries,
    textures: info.memory.textures,
    programs: info.programs?.length ?? 0,
    fps,
    sampledAtMs: nowMs,
    sampleHz: 4,
  };
}

export function createEmptyFrameStats(): FrameStats {
  return {
    drawCalls: 0,
    triangles: 0,
    lines: 0,
    points: 0,
    geometries: 0,
    textures: 0,
    programs: 0,
    fps: 0,
    sampledAtMs: 0,
    sampleHz: STATS_SAMPLE_HZ as 4,
  };
}
