#!/usr/bin/env node
// 单栋建筑 LOD 切换真 GPU 探针：headless Chrome + 硬件 GPU 断言 + 页面交互/切档/阈值变异自证。
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);
const dist = path.join(demoRoot, "dist");
const outFile = process.env.PROBE_OUT || path.join(demoRoot, "out", "report-lod-switch-probe.json");
const WIDTH = 1280;
const HEIGHT = 800;
const EXPECTED_BANDS = ["k7", "k7-low", "k7-lite", "k7-mini", "aggregate-box"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadChromeGpu() {
  const candidates = [
    path.resolve(demoRoot, "scripts/chrome-gpu.mjs"),
    path.resolve(demoRoot, "scripts/chrome-gpu.mjs"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return { lib: await import(pathToFileURL(p).href), path: p };
  }
  throw new Error("[chrome-gpu] chrome-gpu.mjs not found: " + candidates.join(" | "));
}

function mimeOf(file) {
  switch (path.extname(file).toLowerCase()) {
    case ".html": return "text/html; charset=utf-8";
    case ".js": return "text/javascript; charset=utf-8";
    case ".json": return "application/json; charset=utf-8";
    case ".glb": return "model/gltf-binary";
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".bmp": return "image/bmp";
    case ".webp": return "image/webp";
    default: return "application/octet-stream";
  }
}

function assertDistFresh() {
  for (const name of ["lod-switch.html", "lodSwitch.js", "bundle.js"]) {
    const p = path.join(dist, name);
    if (!fs.existsSync(p)) throw new Error(`dist/${name} missing; run webpack production build first`);
  }
}

function startServer() {
  const requested = [];
  const requestStatus = {};
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    requested.push(url);
    const rel = url === "/" ? "/index.html" : url;
    const file = path.join(dist, path.normalize(rel).replace(/^([/\\])+/, ""));
    const relCheck = path.relative(dist, file);
    if (relCheck.startsWith("..") || path.isAbsolute(relCheck) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      requestStatus[url] = 404;
      res.writeHead(404);
      res.end("not found");
      return;
    }
    requestStatus[url] = 200;
    res.writeHead(200, { "content-type": mimeOf(file), "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port, requested, requestStatus }));
  });
}

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    path.join(process.env["PROGRAMFILES"] || "", "Google/Chrome/Application/chrome.exe"),
    path.join(process.env["PROGRAMFILES(X86)"] || "", "Google/Chrome/Application/chrome.exe"),
    path.join(process.env["LOCALAPPDATA"] || "", "Google/Chrome/Application/chrome.exe"),
    path.join(process.env["PROGRAMFILES"] || "", "Microsoft/Edge/Application/msedge.exe"),
    path.join(process.env["PROGRAMFILES(X86)"] || "", "Microsoft/Edge/Application/msedge.exe"),
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error("no Chrome/Edge found");
}

async function waitJsonList(debugPort) {
  for (let i = 0; i < 200; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const list = await res.json();
      // branch-justification: CDP /json/list target.type is protocol enum (page)
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch {
      /* retry */
    }
    await sleep(50);
  }
  throw new Error("devtools endpoint never came up");
}

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.id = 0;
    this.pending = new Map();
    this.logs = [];
    socket.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      // branch-justification: CDP event names are protocol enum values
      if (msg.method === "Runtime.exceptionThrown") {
        this.logs.push("exception: " + (msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text));
      }
      // branch-justification: CDP event names and console type are protocol enum values
      if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        this.logs.push("console.error: " + (msg.params?.args || []).map((a) => a.value ?? a.description).join(" "));
      }
      if (msg.id != null) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
        else entry.resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJson(expression) {
    const result = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      const text = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
      throw new Error(`evaluate failed: ${text}`);
    }
    return result.result.value;
  }
}

async function evalJs(cdp, body) {
  const raw = await cdp.evalJson(`JSON.stringify((() => { ${body} })())`);
  return raw === undefined ? undefined : JSON.parse(raw);
}

async function waitReady(cdp, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const state = await evalJs(cdp, "return window.__lodSwitch ? window.__lodSwitch.state() : null;");
      if (state && state.ready) return state;
    } catch {
      /* page still loading */
    }
    await sleep(150);
  }
  throw new Error("window.__lodSwitch.state().ready never became true");
}

async function main() {
  const { lib: gpuLib, path: gpuLibPath } = await loadChromeGpu();
  const { CHROME_GPU_ARGS, GPU_RENDERER_PROBE, assertHardwareGL } = gpuLib;
  assertDistFresh();
  const { server, port, requested, requestStatus } = await startServer();
  const debugPort = await new Promise((resolve) => {
    const s = http.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "lod-switch-probe-"));
  const browser = findBrowser();
  const url = `http://127.0.0.1:${port}/lod-switch.html`;
  const child = spawn(
    browser,
    [
      "--headless=new",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      ...CHROME_GPU_ARGS,
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      `--window-size=${WIDTH},${HEIGHT}`,
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  let socket;
  const result = {
    scenario: "lod-switch-probe",
    ok: false,
    checks: [],
    gpu: { libPath: gpuLibPath, renderer: null },
    detail: {},
    requests: null,
    logs: [],
  };
  const check = (name, ok, detail) => result.checks.push({ name, ok: !!ok, detail });
  try {
    const page = await waitJsonList(debugPort);
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve);
      socket.addEventListener("error", reject);
    });
    const cdp = new Cdp(socket);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Page.navigate", { url });
    const initial = await waitReady(cdp, 180000);
    result.gpu.renderer = assertHardwareGL(await cdp.evalJson(GPU_RENDERER_PROBE));
    check("G166: WebGL 硬件 renderer（非软件光栅）", true, result.gpu.renderer);

    const s0 = await evalJs(cdp, "return window.__lodSwitch.state();");
    result.detail.initial = s0;
    check("buildingCount === 1（只渲染一栋真实 k7 建筑）", s0.buildingCount === 1, s0.building);
    check(
      "5 档顺序与 L3_LOD_BANDS representation 一致",
      Array.isArray(s0.bands) &&
        s0.bands.length === 5 &&
        s0.bands.every((band, index) => band.representation === EXPECTED_BANDS[index]),
      s0.bands.map((b) => b.representation),
    );
    check(
      "每档 tri 为真实几何三角面数（全部 > 0）",
      s0.bands.every((band) => typeof band.tri === "number" && band.tri > 0),
      s0.bands.map((b) => b.tri),
    );
    check(
      "默认 auto / tier=0(k7) / 屏幕占比高于 tier0 阈值（阈值与 screenArea 同源）",
      s0.mode === "auto" &&
        s0.tier === 0 &&
        s0.tierName === s0.bands[0].representation &&
        s0.thresholds.length === 5 &&
        s0.screenArea >= s0.thresholds[0],
      { mode: s0.mode, tier: s0.tier, dist: s0.dist, screenArea: s0.screenArea, threshold0: s0.thresholds[0] },
    );
    const thresholdFormulaOk = await evalJs(
      cdp,
      `const s = window.__lodSwitch.state();
       const side = s.areaSide;
       const screen = Math.pow(side / s.dist, 2);
       const thOk = s.bands.every((b, i) => Math.abs(s.thresholds[i] - Math.pow(3 / b.refDistanceM, 2)) < 1e-9);
       const radiusOk = s.bands.every((b, i) => Math.abs(b.refDistanceM - (b.radiusM * 3 / side)) < 1e-9);
       return { screen, expectScreen: s.screenArea, thOk, radiusOk, rel: Math.abs(screen - s.screenArea) / screen };`,
    );
    check("screenArea/thresholds 换算 = areaSide^2/dist^2 与 (3/refDistanceM)^2 同源", thresholdFormulaOk.rel < 1e-9 && thresholdFormulaOk.thOk && thresholdFormulaOk.radiusOk, thresholdFormulaOk);

    const dom = await evalJs(
      cdp,
      `const btns = [...document.querySelectorAll('#tier-buttons button')];
       const canvases = [...document.querySelectorAll('canvas')];
       const text = (id) => (document.getElementById(id)?.textContent || '');
       return {
         buttonCount: btns.length,
         tiers: btns.map((b) => Number(b.dataset.tier)),
         labels: btns.map((b) => b.textContent),
         canvasTotal: canvases.length,
         canvasGl: canvases.filter((c) => c.getContext('webgl2') !== null || c.getContext('webgl') !== null).length,
         hud: {
           tier: text('hud-tier'), rep: text('hud-rep'), tri: text('hud-tri'), dist: text('hud-dist'),
           screen: text('hud-screen'), threshold: text('hud-threshold'), mode: text('hud-mode'),
         },
       };`,
    );
    result.detail.dom = dom;
    check(
      "5 个档位按钮 + 顺序正确 + 单 WebGL canvas",
      dom.buttonCount === 5 &&
        dom.tiers.every((t, i) => t === i) &&
        dom.labels.every((label, i) => label.includes(EXPECTED_BANDS[i])) &&
        dom.canvasTotal === 1 &&
        dom.canvasGl === 1,
      { buttonCount: dom.buttonCount, tiers: dom.tiers, labels: dom.labels, canvasTotal: dom.canvasTotal, canvasGl: dom.canvasGl },
    );
    check(
      "HUD 显示档位名/实际三角面/距离/屏幕占比/阈值",
      dom.hud.rep.includes("k7") &&
        dom.hud.tri.includes(String(s0.tri)) &&
        dom.hud.dist.includes(s0.dist.toFixed(1)) &&
        dom.hud.screen.length > 0 &&
        dom.hud.threshold.includes("阈值"),
      dom.hud,
    );

    const radiusHits = await evalJs(
      cdp,
      `const api = window.__lodSwitch;
       api.setMode('auto');
       const radii = api.state().bands.map((b) => b.radiusM);
       const hits = [];
       for (let i = 0; i < radii.length; i += 1) {
         api.setDist(radii[i]);
         hits.push(api.state().tier);
       }
       api.setDist(28);
       return { radii, hits };`,
    );
    result.detail.radiusHits = radiusHits;
    check(
      "纯换算单测：距离 = radiusM_i 时 selectLODLevel 命中 tier i（5/5）",
      radiusHits.hits.every((hit, i) => hit === i),
      radiusHits,
    );

    const boundaryHits = await evalJs(
      cdp,
      `const api = window.__lodSwitch;
       api.setMode('auto');
       const pts = [149.9, 150, 150.1, 299.9, 300, 300.1, 599.9, 600, 600.1, 999.9, 1000, 1000.1, 1500];
       const out = [];
       for (const d of pts) {
         api.setDist(d);
         out.push({ d, tier: api.state().tier });
       }
       api.setDist(28);
       return out;`,
    );
    result.detail.boundaryHits = boundaryHits;
    const expectedBoundary = [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4];
    check(
      "基准楼 B 口径边界：149.9/150/150.1 · 299.9/300/300.1 · 599.9/600/600.1 · 999.9/1000/1000.1 · 1500",
      boundaryHits.every((row, i) => row.tier === expectedBoundary[i]),
      boundaryHits,
    );

    const capCaps = s0.bands.map((b) => b.triTarget);
    check(
      "5 档 cap 表 = 10000/5000/2500/1000/12，各档实际 tri <= cap 且 tier4=12",
      JSON.stringify(capCaps) === JSON.stringify([10000, 5000, 2500, 1000, 12]) &&
        s0.bands.every((b) => b.tri > 0 && b.tri <= b.triTarget) &&
        s0.bands[4].tri === 12,
      { caps: capCaps, tris: s0.bands.map((b) => b.tri) },
    );

    const sweeps = await evalJs(
      cdp,
      `const api = window.__lodSwitch;
       api.setMode('auto');
       const points = [25, 40, 100, 200, 250, 300, 430, 500, 600, 800, 2000, 3400];
       const out = [];
       for (const d of points) {
         api.setDist(d);
         const s = api.state();
         out.push({ d, tier: s.tier, rawLevel: s.rawLevel, mode: s.mode });
       }
       return out;`,
    );
    const expectedSweep = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 4, 4];
    result.detail.sweeps = sweeps;
    check(
      "auto 模式滚轮/滑杆距离扫描命中 5 档（>3256m raw=-1 clamp 到末档）",
      sweeps.every((row, i) => row.tier === expectedSweep[i]) &&
        sweeps[sweeps.length - 1].rawLevel === -1,
      sweeps,
    );

    const manual = await evalJs(
      cdp,
      `const api = window.__lodSwitch;
       document.querySelector('#tier-buttons button[data-tier="3"]').click();
       const afterClick = api.state();
       document.getElementById('btn-prev').click();
       const afterPrev = api.state();
       document.getElementById('btn-next').click();
       const afterNext = api.state();
       api.setDist(100);
       const afterManualZoom = api.state();
       const canvas = document.getElementById('view');
       canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 600, bubbles: true, cancelable: true }));
       const afterWheelManual = api.state();
       const slider = document.getElementById('dist-slider');
       slider.value = '200';
       slider.dispatchEvent(new Event('input', { bubbles: true }));
       const afterSliderManual = api.state();
       return {
         afterClick: { mode: afterClick.mode, tier: afterClick.tier, rep: afterClick.tierName, tri: afterClick.tri },
         afterPrev: { mode: afterPrev.mode, tier: afterPrev.tier },
         afterNext: { mode: afterNext.mode, tier: afterNext.tier },
         afterManualZoom: { mode: afterManualZoom.mode, tier: afterManualZoom.tier, dist: afterManualZoom.dist },
         afterWheelManual: { mode: afterWheelManual.mode, tier: afterWheelManual.tier, dist: afterWheelManual.dist },
         afterSliderManual: { mode: afterSliderManual.mode, tier: afterSliderManual.tier, dist: afterSliderManual.dist },
       };`,
    );
    result.detail.manual = manual;
    check(
      "按钮点选档位：mode=manual 且 tier 等于所点档（3→prev 2→next 3）",
      manual.afterClick.mode === "manual" &&
        manual.afterClick.tier === 3 &&
        manual.afterClick.rep === "k7-mini" &&
        manual.afterClick.tri === s0.bands[3].tri &&
        manual.afterPrev.tier === 2 &&
        manual.afterNext.tier === 3,
      manual,
    );
    check(
      "手动模式：滚轮/滑杆只缩放相机、不改档位",
      manual.afterManualZoom.tier === 3 &&
        manual.afterManualZoom.dist === 100 &&
        manual.afterWheelManual.tier === 3 &&
        Math.abs(manual.afterWheelManual.dist - 100) > 10 &&
        manual.afterSliderManual.tier === 3 &&
        manual.afterSliderManual.dist === 200,
      manual,
    );

    const autoFlow = await evalJs(
      cdp,
      `const api = window.__lodSwitch;
       const chk = document.getElementById('auto-toggle');
       chk.checked = true;
       chk.dispatchEvent(new Event('change', { bubbles: true }));
       const afterAuto = api.state();
       const canvas = document.getElementById('view');
       canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 600, bubbles: true, cancelable: true }));
       const afterWheel = api.state();
       return {
         afterAuto: { mode: afterAuto.mode, tier: afterAuto.tier, dist: afterAuto.dist },
         afterWheel: { mode: afterWheel.mode, tier: afterWheel.tier, dist: afterWheel.dist },
       };`,
    );
    result.detail.autoFlow = autoFlow;
    check(
      "自动开关：切回 auto 后按当前距离重算档位；滚轮缩放触发档位变化",
      autoFlow.afterAuto.mode === "auto" &&
        autoFlow.afterAuto.tier === 1 &&
        autoFlow.afterWheel.mode === "auto" &&
        autoFlow.afterWheel.dist > autoFlow.afterAuto.dist + 10 &&
        autoFlow.afterWheel.tier !== autoFlow.afterAuto.tier,
      autoFlow,
    );

    const mutation = await evalJs(
      cdp,
      `const api = window.__lodSwitch;
       api.setMode('auto');
       api.setDist(600);
       const baseState = api.state();
       api.setThresholdMultiplierForTest(4);
       const mutated = api.state();
       api.setThresholdMultiplierForTest(1);
       const restored = api.state();
       return {
         base: { tier: baseState.tier, raw: baseState.rawLevel, th0: baseState.thresholds[0] },
         mutated: { tier: mutated.tier, raw: mutated.rawLevel, th0: mutated.thresholds[0] },
         restored: { tier: restored.tier, raw: restored.rawLevel, th0: restored.thresholds[0] },
       };`,
    );
    result.detail.mutation = mutation;
    check(
      "变异自证：阈值×4 后 selectLODLevel 档位必变，还原后回到原档",
      mutation.base.tier === 2 &&
        mutation.mutated.tier !== mutation.base.tier &&
        Math.abs(mutation.mutated.th0 - mutation.base.th0 * 4) < 1e-9 &&
        mutation.restored.tier === mutation.base.tier,
      mutation,
    );

    const buildingDom = await evalJs(
      cdp,
      `const btns = [...document.querySelectorAll('#building-buttons button[data-building-key]')];
       const s = window.__lodSwitch.state();
       return {
         count: btns.length,
         keys: btns.map((b) => b.dataset.buildingKey),
         labels: btns.map((b) => b.textContent),
         active: btns.filter((b) => b.classList.contains('active')).map((b) => b.dataset.buildingKey),
         buildingKey: s.buildingKey,
         buildingOptions: s.buildingOptions,
       };`,
    );
    result.detail.buildingDom = buildingDom;
    check(
      "建筑切换按钮 >=3 + 默认 b:1541,1560 + state().buildingKey/options 对齐 + active 标记",
      buildingDom.count >= 3 &&
        buildingDom.keys.includes("b:1541,1560") &&
        buildingDom.buildingKey === "b:1541,1560" &&
        Array.isArray(buildingDom.buildingOptions) &&
        buildingDom.buildingOptions.length >= 3 &&
        buildingDom.active.length === 1 &&
        buildingDom.active[0] === "b:1541,1560",
      buildingDom,
    );

    const buildingSwitch = await evalJs(
      cdp,
      `const api = window.__lodSwitch;
       api.setMode('auto');
       api.setDist(28);
       const keys = [...document.querySelectorAll('#building-buttons button[data-building-key]')].map((b) => b.dataset.buildingKey);
       const expected = {
          'b:1541,1560': { floors: 4, district: 'bay', tris: [8124, 4244, 1944, 752, 12], caps: [10000, 5000, 2500, 1000, 12] },
          'b:72,1055': { floors: 5, district: 'sakura', tris: [9224, 4356, 2056, 656, 12], caps: [12500, 6250, 3125, 1250, 12] },
          'b:95,481': { floors: 11, district: 'neon', tris: [21320, 4976, 2616, 2416, 12], caps: [27500, 13750, 6875, 2750, 12] },
          'b:1540,1539': { floors: 10, district: 'bay', tris: [16798, 5732, 2742, 2370, 12], caps: [25000, 12500, 6250, 2500, 12] },
       };
       const rows = [];
       for (const key of keys) {
         document.querySelector('#building-buttons button[data-building-key="' + key + '"]').click();
         const st = api.state();
         const hud = document.getElementById('hud-building')?.textContent || '';
         rows.push({
           key,
           buildingKey: st.buildingKey,
           stateKey: st.building.key,
           floors: st.building.floors,
           district: st.building.district,
           bands: st.bands.map((b) => b.tri),
           caps: st.bands.map((b) => b.triTarget),
           hud,
           active: [...document.querySelectorAll('#building-buttons button.active')].map((b) => b.dataset.buildingKey),
           expected: expected[key] || null,
           buildingCount: st.buildingCount,
         });
       }
       document.querySelector('#building-buttons button[data-building-key="b:1541,1560"]').click();
       const back = api.state();
       return { keys, rows, back: { buildingKey: back.buildingKey, stateKey: back.building.key, bands: back.bands.map((b) => b.tri), hud: document.getElementById('hud-building')?.textContent || '' } };`,
    );
    result.detail.buildingSwitch = buildingSwitch;
    check(
      "逐个点击建筑按钮：state().buildingKey/building.key/floors/district/HUD/bands tri+Q1 缩放 cap 跟着变，切回默认一致",
      buildingSwitch.keys.length >= 3 &&
        buildingSwitch.rows.every(
          (r) =>
            r.buildingKey === r.key &&
            r.stateKey === r.key &&
            r.expected &&
            r.floors === r.expected.floors &&
            r.district === r.expected.district &&
            r.hud.includes(r.key) &&
            r.hud.includes(r.floors + " 层") &&
            r.active.length === 1 &&
            r.active[0] === r.key &&
            r.buildingCount === 1 &&
            JSON.stringify(r.bands) === JSON.stringify(r.expected.tris) &&
            JSON.stringify(r.caps) === JSON.stringify(r.expected.caps) &&
            r.bands.slice(0, 4).every((v, i) => v <= r.caps[i]) &&
            r.bands[4] === 12,
        ) &&
        // branch-justification: 探针断言切回默认楼的冻结测试键 b:1541,1560（demo 默认建筑约定，非业务分支）
        buildingSwitch.back.buildingKey === "b:1541,1560" &&
        // branch-justification: 探针断言切回默认楼的冻结测试键 b:1541,1560（demo 默认建筑约定，非业务分支）
        buildingSwitch.back.stateKey === "b:1541,1560" &&
        buildingSwitch.back.hud.includes("b:1541,1560"),
      buildingSwitch,
    );

    const zeroDist = await evalJs(
      cdp,
      `const api = window.__lodSwitch;
       const canvas = document.getElementById('view');
       const slider = document.getElementById('dist-slider');
       api.setMode('auto');
       api.setDist(0);
       const s0 = api.state();
       const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
       let nonBg = 0, total = 0;
       if (gl) {
         const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
         const px = new Uint8Array(w * h * 4);
         gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
         const stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 20000)));
         for (let y = 0; y < h; y += stride) for (let x = 0; x < w; x += stride) {
           const i = (y * w + x) * 4;
           total += 1;
           if (Math.abs(px[i] - 13) > 6 || Math.abs(px[i + 1] - 15) > 6 || Math.abs(px[i + 2] - 20) > 6) nonBg += 1;
         }
       }
       const zero = {
         dist: s0.dist, tier: s0.tier, screenArea: s0.screenArea, screenFinite: Number.isFinite(s0.screenArea),
         slider: slider.value,
         cameraPosition: s0.cameraPosition, cameraQuaternion: s0.cameraQuaternion, cameraMatrixFinite: s0.cameraMatrixFinite,
         target: [s0.building.x, s0.building.height * 0.5, s0.building.z],
         nonBgRatio: total > 0 ? nonBg / total : 0,
         hudDist: document.getElementById('hud-dist')?.textContent || '',
       };
       api.setDist(-5);
       const neg = api.state();
       api.setDist(28);
       const pos = api.state();
       api.setDist(1);
       canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -600, bubbles: true, cancelable: true }));
       const wheel = api.state();
       api.setDist(28);
       return { zero, negDist: neg.dist, posDist: pos.dist, wheelDist: wheel.dist };`,
    );
    result.detail.zeroDist = zeroDist;
    const z = zeroDist.zero;
    const posOk =
      Array.isArray(z.cameraPosition) &&
      z.cameraPosition.length === 3 &&
      z.cameraPosition.every(Number.isFinite) &&
      z.cameraPosition.every((v, i) => Math.abs(v - z.target[i]) < 1e-6);
    check(
      "setDist(0)：dist=0/tier=0/screenArea 有限/slider=0/HUD=0.0 m/相机 position=target 且 matrixWorld 有限/像素非背景>0",
      z.dist === 0 &&
        z.tier === 0 &&
        z.screenFinite &&
        z.slider === "0" &&
        z.hudDist.includes("0.0") &&
        posOk &&
        z.cameraMatrixFinite === true &&
        z.cameraQuaternion.every(Number.isFinite) &&
        z.nonBgRatio > 0.001 &&
        zeroDist.negDist === 0 &&
        zeroDist.posDist === 28 &&
        zeroDist.wheelDist === 0,
      zeroDist,
    );

    const badStatus = Object.entries(requestStatus).filter(([u, s]) => s !== 200 && u !== "/favicon.ico");
    result.requests = { count: requested.length, requestStatus, badStatus };
    check(
      "页面资源请求 200（lod-switch.html / lodSwitch.js / 贴图）",
      requestStatus["/lod-switch.html"] === 200 && requestStatus["/lodSwitch.js"] === 200 && badStatus.length === 0,
      { html: requestStatus["/lod-switch.html"], js: requestStatus["/lodSwitch.js"], badStatus, count: requested.length },
    );
    check("无 console.error / 未捕获异常", cdp.logs.length === 0, cdp.logs);
    result.logs = cdp.logs.slice(-8);
    result.ok = result.checks.every((c) => c.ok);
  } catch (e) {
    result.checks.push({ name: "probe error", ok: false, error: String(e?.message || e) });
  } finally {
    try { socket?.close(); } catch { /* ignore */ }
    try { child.kill(); } catch { /* ignore */ }
    server.close();
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(result, null, 2), "utf8");
  for (const c of result.checks) {
    console.log(`${c.ok ? "PASS" : "FAIL"} | ${c.name}${c.ok ? "" : " | " + JSON.stringify(c.detail ?? c.error)}`);
  }
  console.log(`lod-switch-probe: ${result.checks.filter((c) => c.ok).length}/${result.checks.length} ok=${result.ok}`);
  console.log(JSON.stringify(result.detail.initial?.bands?.map((b) => ({ i: b.index, rep: b.representation, radiusM: b.radiusM, tri: b.tri }))));
  process.exit(result.ok ? 0 : 1);
}

main().catch((e) => {
  console.error(String(e?.stack || e));
  process.exit(1);
});
