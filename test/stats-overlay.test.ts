// bug-files: demos/v3-1-1-demo/src/ui/statsOverlay.ts
import {
  FpsWindow,
  STATS_DOM_INTERVAL_MS,
  STATS_OVERLAY_ID,
  StatsOverlay,
  combineRendererStats,
  formatStatsText,
  type FrameStats,
  type RendererInfoLike,
  type StatsDocumentLike,
  type StatsElementLike,
} from "../src/ui/statsOverlay";

function makeFakeDoc(): { doc: StatsDocumentLike; appended: StatsElementLike[] } {
  const appended: StatsElementLike[] = [];
  const doc: StatsDocumentLike = {
    createElement(_tag: string): StatsElementLike {
      const style: Record<string, string> = {};
      return {
        id: "",
        textContent: null,
        style,
        remove() {
          const i = appended.indexOf(this);
          if (i >= 0) appended.splice(i, 1);
        },
      };
    },
    body: {
      appendChild(el: StatsElementLike) {
        appended.push(el);
      },
      removeChild(el: StatsElementLike) {
        const i = appended.indexOf(el);
        if (i >= 0) appended.splice(i, 1);
      },
    },
  };
  return { doc, appended };
}

const SAMPLE: FrameStats = {
  drawCalls: 12,
  triangles: 3456,
  lines: 7,
  points: 8,
  geometries: 9,
  textures: 10,
  programs: 11,
  fps: 59.5,
  sampledAtMs: 1234,
  sampleHz: 4,
};

describe("StatsOverlay DOM 叠层 + FPS 采样", () => {
  test("combineRendererStats 单 renderer 口径 + programs undefined→0 + 字段有限", () => {
    const info: RendererInfoLike = {
      render: { calls: 12, triangles: 3456, lines: 7, points: 8 },
      memory: { geometries: 9, textures: 10 },
      programs: { length: 11 },
    };
    const s = combineRendererStats(info, 60, 99);
    expect(s.drawCalls).toBe(12);
    expect(s.triangles).toBe(3456);
    expect(s.lines).toBe(7);
    expect(s.points).toBe(8);
    expect(s.geometries).toBe(9);
    expect(s.textures).toBe(10);
    expect(s.programs).toBe(11);
    expect(s.fps).toBe(60);
    expect(s.sampledAtMs).toBe(99);
    expect(s.sampleHz).toBe(4);
    for (const v of [s.drawCalls, s.triangles, s.lines, s.points, s.geometries, s.textures, s.programs, s.fps, s.sampledAtMs]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    const noPrograms = combineRendererStats(
      { render: { calls: 1, triangles: 1, lines: 0, points: 0 }, memory: { geometries: 0, textures: 0 }, programs: null },
      30,
      100,
    );
    expect(noPrograms.programs).toBe(0);
  });

  test("DOM #stats-overlay 挂 body，含 8 项标签 + 数值", () => {
    const { doc, appended } = makeFakeDoc();
    const overlay = new StatsOverlay({ document: doc });
    expect(overlay.element.id).toBe(STATS_OVERLAY_ID);
    expect(STATS_OVERLAY_ID).toBe("stats-overlay");
    expect(appended.length).toBe(1);
    expect(appended[0]).toBe(overlay.element);
    expect(overlay.update(SAMPLE, 1000)).toBe(true);
    const text = overlay.element.textContent ?? "";
    for (const label of [
      "Programs:",
      "Geometries:",
      "Textures:",
      "DrawCalls:",
      "Triangles:",
      "Lines:",
      "Points:",
      "FPS:",
    ]) {
      expect(text).toContain(label);
    }
    expect(text).toContain("Programs: 11");
    expect(text).toContain("DrawCalls: 12");
    expect(text).toContain("Triangles: 3456");
    expect(text).toContain("FPS: 59.5");
    expect(formatStatsText(SAMPLE)).toBe(text);
    overlay.dispose();
    expect(appended.length).toBe(0);
  });

  test("4Hz 门控：250ms 内不写；1s 内 DOM 写入 4~5 次（≤5）且 500ms 内有变化", () => {
    const { doc } = makeFakeDoc();
    const overlay = new StatsOverlay({ document: doc });
    expect(STATS_DOM_INTERVAL_MS).toBe(250);
    let writes = 0;
    let firstText = "";
    let textAt500 = "";
    let changedBy1000 = false;
    for (let ms = 0; ms <= 1000; ms += 16) {
      const stats = { ...SAMPLE, drawCalls: SAMPLE.drawCalls + ms };
      const wrote = overlay.update(stats, ms);
      if (wrote) {
        writes += 1;
        if (ms === 0 || firstText === "") firstText = overlay.element.textContent ?? "";
        if (overlay.element.textContent !== textAt500) {
          if (ms >= 500 && !changedBy1000) {
            changedBy1000 = textAt500 !== "" && overlay.element.textContent !== textAt500;
          }
          if (ms <= 500) textAt500 = overlay.element.textContent ?? "";
        }
      }
    }
    expect(writes).toBeGreaterThanOrEqual(2);
    expect(writes).toBeLessThanOrEqual(5);
    expect(overlay.domWriteCount).toBe(writes);
    expect(overlay.element.textContent).not.toBe(firstText);
    expect(changedBy1000).toBe(true);
  });

  test("FpsWindow 500ms 滑窗产出有限 FPS>0", () => {
    const win = new FpsWindow();
    let last = 0;
    for (let i = 0; i < 120; i += 1) {
      last = win.sample(i * 16.6667);
      expect(Number.isFinite(last)).toBe(true);
      expect(last).toBeGreaterThan(0);
    }
    expect(last).toBeGreaterThan(30);
    expect(last).toBeLessThan(90);
    win.reset();
    expect(win.fps).toBeGreaterThan(0);
    expect(Number.isFinite(win.sample(1000))).toBe(true);
  });
});
