#!/usr/bin/env node
// arch v2 B stats 探针：真实 headless 页面校验 meta().stats 字段 + #stats-overlay DOM 4Hz。
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);
const dist = path.join(demoRoot, "dist");
const WIDTH = 1280;
const HEIGHT = 800;
const OUT_FILE = process.env.STATS_OUT || path.join(demoRoot, "out", "report-stats-B.json");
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
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".png":
      return "image/png";
    case ".glb":
      return "model/gltf-binary";
    default:
      return "application/octet-stream";
  }
}

function assertDistFresh() {
  const bundlePath = path.join(dist, "bundle.js");
  if (!fs.existsSync(bundlePath)) throw new Error("dist/bundle.js missing; run webpack --mode production first");
  let newest = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else newest = Math.max(newest, fs.statSync(p).mtimeMs);
    }
  };
  walk(path.join(demoRoot, "src"));
  const bundleMtime = fs.statSync(bundlePath).mtimeMs;
  if (bundleMtime < newest) {
    throw new Error(
      `dist/bundle.js is stale (bundle ${new Date(bundleMtime).toISOString()} < src ${new Date(newest).toISOString()}); run webpack --mode production first`,
    );
  }
}

function startServer() {
  if (!fs.existsSync(path.join(dist, "index.html"))) throw new Error("dist/index.html missing, run webpack first");
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = url === "/" ? "/index.html" : url;
    const file = path.join(dist, path.normalize(rel).replace(/^([/\\])+/, ""));
    const relCheck = path.relative(dist, file);
    if (relCheck.startsWith("..") || path.isAbsolute(relCheck) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": mimeOf(file), "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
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
  throw new Error(`no Chrome/Edge found (tried ${candidates.length} paths)`);
}

async function waitJsonList(debugPort) {
  for (let i = 0; i < 200; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const list = await res.json();
      // branch-justification: CDP /json/list 返回的 target.type 是 DevTools 协议固定枚举，探针必须挑 page tab
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch {
      /* not up yet */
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
      // branch-justification: CDP 事件名是 DevTools 协议固定枚举（Runtime.exceptionThrown/consoleAPICalled），不可配置化
      if (msg.method === "Runtime.exceptionThrown") {
        this.logs.push("exception: " + (msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text));
      }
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

async function waitReady(cdp, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const raw = await cdp.evalJson(
        "JSON.stringify({ready: !!(window.__demo && window.__demo.ready), error: (window.__demo && window.__demo.error) || null})",
      );
      const state = JSON.parse(raw);
      if (state.error) throw new Error(`page error: ${state.error}`);
      if (state.ready) return;
    } catch (e) {
      if (String(e.message || e).startsWith("page error:")) throw e;
    }
    await sleep(150);
  }
  throw new Error("window.__demo.ready never became true");
}

const LABELS = ["Programs:", "Geometries:", "Textures:", "DrawCalls:", "Triangles:", "Lines:", "Points:", "FPS:"];
const NUM_FIELDS = ["drawCalls", "triangles", "lines", "points", "geometries", "textures", "programs", "fps", "sampledAtMs"];

async function main() {
  const { lib: gpuLib, path: gpuLibPath } = await loadChromeGpu();
  const { CHROME_GPU_ARGS, GPU_RENDERER_PROBE, assertHardwareGL } = gpuLib;
  assertDistFresh();
  const { server, port } = await startServer();
  const debugPort = await new Promise((resolve) => {
    const s = http.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "stats-b-profile-"));
  const browser = findBrowser();
  const url = `http://127.0.0.1:${port}/`;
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
  const result = { scenario: "stats-probe-B", ok: false, gpu: { libPath: gpuLibPath, renderer: null }, checks: [], stats: null, dom: null, logs: [] };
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
    result.logs = null;
    globalThis.__probeCdp = cdp;
    await waitReady(cdp, 180000);
    const rendererProbe = await cdp.evalJson(GPU_RENDERER_PROBE);
    result.gpu.renderer = assertHardwareGL(rendererProbe);
    result.checks.push({ name: "G166: WebGL 硬件 renderer（非软件光栅）", ok: true, detail: result.gpu.renderer });
    await cdp.evalJson("JSON.stringify(window.__demo.setRenderScale(0.25))");
    await cdp.evalJson("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))");
    const rawStats = JSON.parse(
      await cdp.evalJson("JSON.stringify((window.__demo.meta() || {}).stats || null)"),
    );
    result.stats = rawStats;
    const fieldsOk =
      !!rawStats &&
      NUM_FIELDS.every((k) => typeof rawStats[k] === "number" && Number.isFinite(rawStats[k])) &&
      rawStats.drawCalls > 0 &&
      rawStats.triangles > 0 &&
      rawStats.programs > 0 &&
      rawStats.fps > 0 &&
      rawStats.sampleHz === 4;
    const legacy = JSON.parse(
      await cdp.evalJson(
        "JSON.stringify((() => { const m = window.__demo.meta() || {}; const h = window.__demo.hud() || {}; const lod = m.lod || {}; const visByTier = lod.visible && Array.isArray(lod.visible.byTier) ? lod.visible.byTier : null; const selByTier = lod.selected && Array.isArray(lod.selected.byTier) ? lod.selected.byTier : null; const sum = (a) => a ? a.reduce((x, y) => x + (Number(y) || 0), 0) : -1; return { rendererMemory: 'rendererMemory' in m, whole: 'whole' in m, window: 'window' in m, hysteresis: 'hysteresis' in m, terrain: 'terrain' in m, dataTrees: !!(m.data && ('trees' in m.data || 'props' in m.data)), visibleTrees: !!(m.visible && ('trees' in m.visible || 'props' in m.visible || 'ruins' in m.visible)), hudGlb: 'glbLoaded' in h || 'glbVisible' in h || 'glbDestroyed' in h, hasLod: 'lod' in m, lodBandsLen: Array.isArray(lod.bands) ? lod.bands.length : -1, lodRenderedLen: lod.counts && Array.isArray(lod.counts.rendered) ? lod.counts.rendered.length : -1, lodVisibleSum: sum(visByTier), lodSelectedSum: sum(selByTier), lodCulled: lod.culled, hasK7: !!(m.k7 && Array.isArray(m.k7.activeKeys)), hasRegionLayer: 'regionLayer' in m, hasStats: !!m.stats, activeKeysLen: m.k7 && Array.isArray(m.k7.activeKeys) ? m.k7.activeKeys.length : -1, visibleBuildings: m.visible ? m.visible.buildings : -1, regionRendered: m.regionLayer ? m.regionLayer.rendered : null, lodCrossTier: lod.visibleRendered && Array.isArray(lod.visibleRendered.byTier) ? lod.visibleRendered.byTier : null, lodCrossTotal: lod.visibleRendered ? lod.visibleRendered.total : -1, lodOverhead: lod.triangles ? lod.triangles.overhead : -1, lodOverheadBudget: lod.triangles ? lod.triangles.overheadBudget : -1, lodMidGrades: lod.layers && Array.isArray(lod.layers.midGrades) ? lod.layers.midGrades.map((g) => ({ tier: g.tier, rendered: g.rendered, triangles: g.triangles, trisPerInstance: g.trisPerInstance, representation: g.representation })) : null, lodK7LiveBatchMeshes: lod.layers && typeof lod.layers.k7LiveBatchMeshes === 'number' ? lod.layers.k7LiveBatchMeshes : -1, lodK7HostLiveBatches: lod.layers && typeof lod.layers.hostLiveBatches === 'number' ? lod.layers.hostLiveBatches : -1, lodAggregateRendered: lod.layers && lod.layers.aggregate ? lod.layers.aggregate.rendered : -1, visByTier: visByTier }; })())",
      ),
    );
    result.legacy = legacy;
    const metaHasNoLegacy =
      !legacy.rendererMemory &&
      !legacy.whole &&
      !legacy.window &&
      !legacy.hysteresis &&
      !legacy.terrain &&
      !legacy.dataTrees &&
      !legacy.visibleTrees &&
      !legacy.hudGlb;
    result.checks.push({ name: "meta().stats 8 fields >0 finite + sampleHz=4", ok: fieldsOk });
    result.checks.push({ name: "meta()/hud() 旧字段清除（rendererMemory/whole/window/hysteresis/terrain/trees/props/ruins/glb*）", ok: metaHasNoLegacy, detail: legacy });
    const crossTier = legacy.lodCrossTier;
    const visTier = legacy.visByTier;
    const midGrades = legacy.lodMidGrades;
    const noMid = midGrades === null;
    // R1 5 档：k7(0..3) + aggregate(4) 独立层逐档===visibleByTier；无 midGrades。
    const crossOk =
      Array.isArray(crossTier) &&
      crossTier.length === 5 &&
      Array.isArray(visTier) &&
      visTier.length === 5 &&
      crossTier.every((v, i) => v === visTier[i]) &&
      legacy.lodCrossTotal === crossTier.reduce((a, b) => a + (Number(b) || 0), 0) &&
      legacy.visibleBuildings === legacy.lodCrossTotal &&
      legacy.lodAggregateRendered === visTier[4] &&
      legacy.lodK7LiveBatchMeshes >= 0 &&
      legacy.lodK7HostLiveBatches >= 0 &&
      legacy.lodOverhead >= 0 &&
      legacy.lodOverhead <= legacy.lodOverheadBudget;
    result.checks.push({
      name: "C12 meta(): lod 5 档（bands/rendered=5）+ 同源 visible.buildings===ΣvisibleByTier / 独立 cross: k7(0..3)+aggregate(4) 逐档===visibleByTier + overhead∈[0,budget] + k7.activeKeys 数组 + 无 midGrades",
      ok:
        legacy.hasLod &&
        legacy.lodBandsLen === 5 &&
        legacy.lodRenderedLen === 5 &&
        legacy.hasK7 &&
        legacy.activeKeysLen >= 0 &&
        legacy.visibleBuildings === legacy.lodVisibleSum &&
        crossOk &&
        noMid &&
        legacy.hasStats,
      detail: {
        hasLod: legacy.hasLod,
        lodBandsLen: legacy.lodBandsLen,
        lodRenderedLen: legacy.lodRenderedLen,
        activeKeysLen: legacy.activeKeysLen,
        visibleBuildings: legacy.visibleBuildings,
        lodVisibleSum: legacy.lodVisibleSum,
        lodSelectedSum: legacy.lodSelectedSum,
        lodCulled: legacy.lodCulled,
        lodCrossTier: crossTier,
        lodCrossTotal: legacy.lodCrossTotal,
        visByTier: visTier,
        lodOverhead: legacy.lodOverhead,
        lodOverheadBudget: legacy.lodOverheadBudget,
        lodMidGrades: midGrades,
        lodK7LiveBatchMeshes: legacy.lodK7LiveBatchMeshes,
        lodK7HostLiveBatches: legacy.lodK7HostLiveBatches,
        lodAggregateRendered: legacy.lodAggregateRendered,
      },
    });
    const defaultView = JSON.parse(
      await cdp.evalJson(
        `JSON.stringify((() => {
          const m = window.__demo.meta() || {};
          const keys = m.k7 && Array.isArray(m.k7.activeKeys) ? m.k7.activeKeys : [];
          const targetKey = "b:1536,1554";
          let inFrustum = 0;
          const inFrustumKeys = [];
          for (const key of keys) {
            const mm = /^b:(-?\\d+),(-?\\d+)$/.exec(key);
            if (!mm) continue;
            const col = Number(mm[1]);
            const row = Number(mm[2]);
            const x = col * 32 - 98304 / 2 + 16;
            const z = row * 32 - 49152 + 16;
            const p = window.__demo.projectPoint ? window.__demo.projectPoint(x, 20, z) : null;
            if (p && p.inside) { inFrustum += 1; inFrustumKeys.push(key); }
          }
          const targetProj = window.__demo.projectPoint ? window.__demo.projectPoint(16, 20, 592) : null;
          const lod = m.lod || {};
          const visByTier = lod.visible && Array.isArray(lod.visible.byTier) ? lod.visible.byTier : [];
          const lodVisibleTotal = visByTier.reduce((a, b) => a + (Number(b) || 0), 0);
          const crossByTier = lod.visibleRendered && Array.isArray(lod.visibleRendered.byTier) ? lod.visibleRendered.byTier : [];
          const crossTotal = crossByTier.reduce((a, b) => a + (Number(b) || 0), 0);
          const lodInfo = window.__demo.lodInfoOf ? window.__demo.lodInfoOf(targetKey) : null;
          const bands = Array.isArray(lod.bands) ? lod.bands : [];
          const hd = window.__demo.hugeDebug ? window.__demo.hugeDebug() : null;
          const camPos = hd && hd.camera ? hd.camera.pos : null;
          const targetDist = camPos ? Math.hypot(Number(camPos[0]) - 16, Number(camPos[2]) - 592) : null;
          let nearestKey = null;
          let nearestDist = null;
          let nearestTier = null;
          if (camPos) {
            let best = Infinity;
            for (const key of keys) {
              const mm2 = /^b:(-?\\d+),(-?\\d+)$/.exec(key);
              if (!mm2) continue;
              const xx = Number(mm2[1]) * 32 - 98304 / 2 + 16;
              const zz = Number(mm2[2]) * 32 - 49152 + 16;
              const dd = Math.hypot(Number(camPos[0]) - xx, Number(camPos[2]) - zz);
              if (dd < best) { best = dd; nearestKey = key; nearestDist = dd; }
            }
            const ni = nearestKey && window.__demo.lodInfoOf ? window.__demo.lodInfoOf(nearestKey) : null;
            nearestTier = ni ? ni.tier : null;
          }
          // B 口径：换档距离 = radiusM * areaSide / BASE_AREA_SIDE（基准 f4 side=sqrt(486)）
          const baseSide = Math.sqrt(486);
          const tfloors = lodInfo && typeof lodInfo.floors === "number" && lodInfo.floors > 0 ? lodInfo.floors : 4;
          const th = (tfloors + 1) * 3.6;
          const areaSide = Math.sqrt((18 * th + th * 18 + 18 * 18) / 2);
          const scale = areaSide / baseSide;
          let expectedTier = bands.length;
          for (let t = 0; t < bands.length; t += 1) {
            if (targetDist !== null && targetDist <= Number(bands[t].radiusM) * scale) { expectedTier = t; break; }
          }
          return {
            activeLen: keys.length,
            hasTargetKey: keys.includes(targetKey),
            inFrustum,
            inFrustumKeys,
            targetProj,
            visibleBuildings: m.visible ? m.visible.buildings : -1,
            lodVisibleTotal,
            visByTier,
            crossByTier,
            crossTotal,
            lodInfo,
            targetDist,
            nearestKey,
            nearestDist,
            nearestTier,
            expectedTier,
            tier0Radius: bands.length ? Number(bands[0].radiusM) : null,
            bandsLen: bands.length,
          };
        })())`,
      ),
    );
    result.defaultView = defaultView;
    result.checks.push({
      name: "C2/R1 默认 L3 机位：b:1536,1554 tier===按 5 档 + B areaSide 推出的 desired tier（预算只降不升）且 selected + 默认视锥内 ≥10 栋 + target 投影 inside + 同源 visible===ΣvisibleByTier / 独立 cross(5) 逐档===visibleByTier",
      ok:
        defaultView.activeLen > 0 &&
        defaultView.inFrustum >= 10 &&
        !!(defaultView.targetProj && defaultView.targetProj.inside) &&
        !!defaultView.lodInfo &&
        defaultView.lodInfo.tier >= defaultView.expectedTier &&
        defaultView.nearestTier !== null &&
        defaultView.nearestTier >= 0 &&
        defaultView.nearestTier <= 5 &&
        defaultView.nearestDist !== null &&
        defaultView.tier0Radius === 150 &&
        defaultView.lodInfo.selected === true &&
        defaultView.visibleBuildings === defaultView.lodVisibleTotal &&
        defaultView.bandsLen === 5 &&
        defaultView.crossByTier.length === 5 &&
        defaultView.crossByTier.every((v, i) => v === defaultView.visByTier[i]) &&
        defaultView.crossTotal === defaultView.lodVisibleTotal,
      detail: defaultView,
    });
    const singleCanvas = JSON.parse(
      await cdp.evalJson(
        "JSON.stringify((() => { const all = [...document.querySelectorAll('canvas')]; const gl = all.filter((c) => c.getContext('webgl2') !== null || c.getContext('webgl') !== null); return { total: all.length, gl: gl.length, ids: all.map((c) => c.id || '(no-id)'), radar: !!document.getElementById('radar'), overlay: !!document.getElementById('overlay-view') }; })())",
      ),
    );
    result.checks.push({
      name: "C2b 干净启动态单 canvas: total===1 / gl===1 / #view / 无 #radar/#overlay-view",
      ok: singleCanvas.total === 1 && singleCanvas.gl === 1 && singleCanvas.ids[0] === "view" && !singleCanvas.radar && !singleCanvas.overlay,
      detail: singleCanvas,
    });
    const overhead = JSON.parse(
      await cdp.evalJson(
        "JSON.stringify((() => { const t0 = performance.now(); let s = 0; for (let i = 0; i < 200; i += 1) { const m = window.__demo.meta(); s += m.stats.drawCalls; } const tMeta = performance.now() - t0; const t1 = performance.now(); const el = document.getElementById('stats-overlay'); for (let i = 0; i < 200; i += 1) { s += (el.textContent || '').length; } const tDom = performance.now() - t1; return { metaPerCallMs: tMeta / 200, domReadPerCallMs: tDom / 200, sink: s }; })())",
      ),
    );
    result.overhead = overhead;
    result.checks.push({ name: "采样/DOM 额外单步耗时 <=2ms", ok: overhead.metaPerCallMs <= 2 && overhead.domReadPerCallMs <= 2, detail: overhead });

    const dom = JSON.parse(
      await cdp.evalJson(
        `JSON.stringify((() => { const el = document.getElementById("stats-overlay"); return { exists: !!el, text: el ? el.textContent || "" : "" }; })())`,
      ),
    );
    result.dom = dom;
    const domLabels = dom.exists && LABELS.every((l) => dom.text.includes(l));
    result.checks.push({ name: "#stats-overlay exists + 8 labels", ok: domLabels });

    const freq = JSON.parse(
      await cdp.evalJson(
        `new Promise((resolve) => {
          const el = document.getElementById("stats-overlay");
          if (!el) { resolve(JSON.stringify({ writes: 0, changed: false })); return; }
          const before = el.textContent || "";
          let writes = 0;
          let rafCount = 0;
          let running = true;
          const countRaf = () => { if (!running) return; rafCount += 1; requestAnimationFrame(countRaf); };
          requestAnimationFrame(countRaf);
          const obs = new MutationObserver((list) => { writes += list.length; });
          obs.observe(el, { childList: true, characterData: true, subtree: true });
          const s0 = window.__demo.meta().stats.sampledAtMs;
          let changed = false;
          let s1 = s0;
          setTimeout(() => { changed = (el.textContent || "") !== before; s1 = window.__demo.meta().stats.sampledAtMs; }, 600);
          setTimeout(() => { running = false; obs.disconnect(); resolve(JSON.stringify({ writes, changed, rafCount, s0, s1, s2: window.__demo.meta().stats.sampledAtMs, vis: document.visibilityState })); }, 1000);
        })`,
      ),
    );
    result.frequency = freq;
    result.checks.push({ name: "DOM 4Hz: writes in 1s <=5 and >=2; changed within 600ms", ok: freq.writes >= 2 && freq.writes <= 5 && freq.changed });
    result.logs = cdp.logs.slice(-8);
    result.ok = result.checks.every((c) => c.ok);
  } catch (e) {
    result.checks.push({ name: "probe error", ok: false, error: String(e?.message || e) });
  } finally {
    try {
      socket?.close();
    } catch {
      /* ignore */
    }
    try {
      child.kill();
    } catch {
      /* ignore */
    }
    server.close();
  }
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(result, null, 2), "utf8");
  console.log(JSON.stringify(result));
  process.exit(result.ok ? 0 : 1);
}

void main();
