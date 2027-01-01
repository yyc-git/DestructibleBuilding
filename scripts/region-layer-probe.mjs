#!/usr/bin/env node
// arch v2 D 探针：静态解耦/删除/资源门 + L4 区域地块 E2E（meta/颜色/12 步/资源请求/边缘/体素插槽）。
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { REGION_PALETTE, REGION_BOUNDARY_COLOR, PROVINCE_BORDER_COLOR } from "../src/core/regionPalette.ts";
import { CHROME_GPU_ARGS, assertHardwareGLViaSend } from "./chrome-gpu.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);
const repoRoot = demoRoot;
const dist = path.join(demoRoot, "dist");
const WIDTH = 1280;
const HEIGHT = 800;
const OUT_FILE = process.env.REGION_LAYER_PROBE_OUT || path.join(demoRoot, "out", "report-region-layer-probe.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function staticChecks() {
  const read = (p) => fs.readFileSync(path.resolve(demoRoot, p), "utf8");
  const rl = read("src/render/regionLayer.ts");
  const rp = read("src/core/regionPalette.ts");
  const main = read("src/main.ts");
  const levels = read("src/core/levels.ts");
  const webpack = read("webpack.config.js");
  const lv = read("src/core/layout.ts");
  const forbidden = /worldData|building|glbLayer/;
  const checks = [
    { name: "regionLayer.ts/regionPalette.ts 无 worldData/building/glbLayer", ok: !forbidden.test(rl) && !forbidden.test(rp) },
    { name: "main.ts 无 terrain/glb 残留且有 flat-ground+regionLayer", ok: !/terrainRuntime|terrainInfoInternal|startTerrainCrossfade|TerrainTexture|GlbLayer|glbLayer|collisionProxyGlb/.test(main) && /flat-ground/.test(main) && /RegionLayer/.test(main) },
    { name: "levels.ts 下线 terrain* 字段且含 voxelBuildings:false", ok: !/terrainTexSize|terrainTileMeters|terrainAnisotropy|terrainCrossfadeMs/.test(levels) && /voxelBuildings:\s*false/.test(levels) },
    { name: "webpack 只拷贝 draco；无 buildings/destruction/地图装饰", ok: !/city\/map\/building/.test(webpack) && !/assets\/buildings/.test(webpack) && !/city\/map\/(tile|tree|prop)/.test(webpack) && /draco/.test(webpack) },
    { name: "regionGenLayer.ts 只 sites（无 roads/forestTrees/natureTree）", ok: !/roadTile|forestTrees|natureTree|natureEntityCache|\broads\b/.test(read("src/core/regionGenLayer.ts")) },
  ];
  return { checks, lv };
}

function mimeOf(file) {
  switch (path.extname(file).toLowerCase()) {
    case ".html": return "text/html; charset=utf-8";
    case ".js": return "text/javascript; charset=utf-8";
    case ".json": return "application/json; charset=utf-8";
    case ".glb": return "model/gltf-binary";
    case ".wasm": return "application/wasm";
    default: return "application/octet-stream";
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
  if (bundleMtime < newest) throw new Error(`dist/bundle.js stale (${bundleMtime} < ${newest}); rebuild webpack`);
}

function startServer() {
  if (!fs.existsSync(path.join(dist, "index.html"))) throw new Error("dist/index.html missing");
  const requested = [];
  const server = http.createServer((req, res) => {
    const rawUrl = (req.url || "/").split("?")[0];
    requested.push(decodeURIComponent(rawUrl));
    const url = decodeURIComponent(rawUrl);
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
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port, requested }));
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
      // branch-justification: CDP /json/list target.type 是 DevTools 固定协议枚举，必须挑 page tab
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

async function main() {
  const result = { scenario: "region-layer-probe-D", ok: false, checks: [], static: null, capOverflow: null, start: null, focus: null, scene: null, perf: null, edge: null, requests: null, logs: [] };
  const check = (name, ok, detail) => result.checks.push({ name, ok: !!ok, detail });
  const { checks: staticList, lv } = staticChecks();
  const staticChecksArr = staticList.map((c) => ({ ...c }));
  result.static = staticChecksArr;
  for (const c of staticChecksArr) check(`static: ${c.name}`, c.ok, c.name);

  let socket = null;
  let child = null;
  let server = null;
  try {
    assertDistFresh();
    const started = await startServer();
    server = started.server;
    const { port, requested } = started;
    const debugPort = await new Promise((resolve) => {
      const s = http.createServer();
      s.listen(0, "127.0.0.1", () => {
        const p = s.address().port;
        s.close(() => resolve(p));
      });
    });
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "region-layer-probe-"));
    const browser = findBrowser();
    const url = `http://127.0.0.1:${port}/`;
    child = spawn(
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
    const page = await waitJsonList(debugPort);
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve);
      socket.addEventListener("error", reject);
    });
    const cdp = new Cdp(socket);
    await cdp.send("Runtime.enable");
    await assertHardwareGLViaSend((m, p) => cdp.send(m, p));
    await cdp.send("Page.enable");
    await cdp.send("Page.navigate", { url });
    await waitReady(cdp, 180000);
    await cdp.evalJson("JSON.stringify(window.__demo.setRenderScale(0.05))");
    await sleep(500);
    const metaL3 = JSON.parse(await cdp.evalJson("JSON.stringify(window.__demo.meta() || null)"));
    result.start = {
      level: metaL3.level,
      hasTerrain: Object.prototype.hasOwnProperty.call(metaL3, "terrain"),
      regionLayer: metaL3.regionLayer,
      voxelLayer: metaL3.voxelLayer,
      levels: (metaL3.levels || []).map((l) => ({ level: l.level, voxelBuildings: l.voxelBuildings, hasTerrain: Object.prototype.hasOwnProperty.call(l, "terrainTexSize") })),
    };
    check("L3 meta 无 terrain 字段", !result.start.hasTerrain);
    check("levels 两级且 voxelBuildings=false / 无 terrain 字段", (metaL3.levels || []).length === 2 && (metaL3.levels || []).every((l) => l.voxelBuildings === false && !("terrainTexSize" in l)));
    check("L3 regionLayer=null / voxelLayer=null", metaL3.regionLayer === null && metaL3.voxelLayer === null);
    check("demo 包加载路径仅 L3/L4（levels 两级）", (metaL3.levels || []).map((l) => l.level).join(",") === "3,4");

    const reqBeforeL4 = requested.length;
    await cdp.evalJson(
      "(async () => { const r = window.__demo.setLevel(4); if (r && r.switched) await window.__demo.stepTransition(); window.__demo.focus(0, 0); window.__demo.advance(0.016); return true; })()",
    );
    await cdp.evalJson("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
    const meta = JSON.parse(await cdp.evalJson("JSON.stringify(window.__demo.meta() || null)"));
    const rl = meta.regionLayer || null;
    result.focus = { level: meta.level, regionLayer: rl, hasTerrain: Object.prototype.hasOwnProperty.call(meta, "terrain"), voxelLayer: meta.voxelLayer };
    const kindSum = rl ? rl.kinds.city + rl.kinds.town + rl.kinds.nature : -1;
    const provSum = rl ? rl.provinceKinds.city + rl.provinceKinds.town + rl.provinceKinds.nature : -1;
    check("L4 meta.regionLayer 存在", meta.level === 4 && !!rl);
    check(
      "C2b L4 全画口径: rendered=272 / cells=256 / provinces=16 / aggregateTiles=64 / farBlocks=16",
      !!rl && rl.rendered === 272 && rl.cells === 256 && rl.provinces === 16 && rl.aggregateTiles === 64 && rl.farBlocks === 16,
      rl,
    );
    check("C2b kinds 和=256 / provinceKinds 和=16 / rebuilds=1", !!rl && kindSum === 256 && provSum === 16 && rl.rebuilds === 1, { kindSum, provSum, rebuilds: rl && rl.rebuilds });
    check(
      "C2b L4 stats 无旧 LOD/cap/frustum 字段",
      !!rl && !("selected" in rl) && !("t0" in rl) && !("t1" in rl) && !("caps" in rl) && !("diff" in rl) && !("frustumCulled" in rl) && !("capDropped" in rl),
      rl && Object.keys(rl),
    );
    check("meta.terrain 不存在 / voxelLayer===null", !result.focus.hasTerrain && meta.voxelLayer === null);
    check("三型覆盖 kinds 均 >0", !!rl && rl.kinds && rl.kinds.city > 0 && rl.kinds.town > 0 && rl.kinds.nature > 0, rl && rl.kinds);

    const sceneInfo = JSON.parse(
      await cdp.evalJson(
        `JSON.stringify((() => {
          const sc = window.__DEMO_SCENE__;
          const g = sc && sc.getObjectByName("region-layer");
          const out = { group: !!g, meshes: {}, ground: null };
          if (g) g.traverse((o) => {
            if (o.name && (o.isInstancedMesh || o.isLineSegments)) {
              out.meshes[o.name] = {
                count: o.isInstancedMesh ? o.count : (o.geometry && o.geometry.drawRange ? o.geometry.drawRange.count : 0),
                color: o.material && o.material.color ? o.material.color.getHex() : null,
                map: !!(o.material && o.material.map),
              };
            }
          });
          const gr = sc && sc.getObjectByName("flat-ground");
          out.ground = gr ? { color: gr.material && gr.material.color ? gr.material.color.getHex() : null, map: !!(gr.material && gr.material.map), name: gr.name } : null;
          return out;
        })())`,
      ),
    );
    result.scene = sceneInfo;
    const meshEntries = Object.entries(sceneInfo.meshes || {});
    const hasColorQuad = (kind) =>
      meshEntries.some(([name, v]) => {
        if (!(v.count > 0)) return false;
        if (name === `region-t0-${kind}`) return v.color === REGION_PALETTE[kind].base;
        if (name === `region-frame-${kind}`) return v.color === REGION_PALETTE[kind].frame;
        if (name === `region-far-${kind}`) return v.color === REGION_PALETTE[kind].far;
        return false;
      });
    check("三型各有 palette 颜色 quad 渲染", ["city", "town", "nature"].every(hasColorQuad), sceneInfo.meshes);
    check(
      "boundary/province 线色与 regionPalette 单源一致",
      sceneInfo.meshes["region-boundary"]?.color === REGION_BOUNDARY_COLOR &&
        sceneInfo.meshes["region-province-border"]?.color === PROVINCE_BORDER_COLOR,
      { boundary: sceneInfo.meshes["region-boundary"], province: sceneInfo.meshes["region-province-border"] },
    );
    check("所有 region 材质无 texture map", meshEntries.every(([, v]) => v.map === false));
    check("flat-ground 纯色（无 map）", !!sceneInfo.ground && sceneInfo.ground.map === false && sceneInfo.ground.color === 0x63774f, sceneInfo.ground);
    check("C2b aggregate mesh 组已删（无 region-agg-* 节点）", !meshEntries.some(([name]) => /^region-agg-/.test(name)));
    const sceneRendered = meshEntries
      .filter(([name]) => /^region-(?:t0|far)-/.test(name))
      .reduce((sum, [, v]) => sum + (v.count || 0), 0);
    check(
      "C2b scene base+far 实例合计 === regionLayer.rendered === 272（frame 不计入）",
      !!rl && sceneRendered === rl.rendered && rl.rendered === 272,
      { sceneRendered, rendered: rl && rl.rendered },
    );
    check(
      "C2b boundary drawRange===2048 / province drawRange===128",
      sceneInfo.meshes["region-boundary"]?.count === 2048 && sceneInfo.meshes["region-province-border"]?.count === 128,
      { boundary: sceneInfo.meshes["region-boundary"], province: sceneInfo.meshes["region-province-border"] },
    );

    const perfRaw = JSON.parse(
      await cdp.evalJson(
        `JSON.stringify((() => {
          const out = [];
          const m0 = window.__demo.meta().regionLayer;
          const base = { rebuilds: m0.rebuilds, rendered: m0.rendered, cells: m0.cells, provinces: m0.provinces };
          const tMeta0 = performance.now();
          let sink = 0;
          for (let k = 0; k < 100; k += 1) sink += window.__demo.meta().stats.drawCalls;
          const metaPerCallMs = (performance.now() - tMeta0) / 100;
          for (let i = 0; i < 12; i += 1) {
            const tx = (i - 5) * 800;
            const tz = ((i % 3) - 1) * 700;
            const yaw = (i % 2 === 0 ? 30 : 150) * Math.PI / 180;
            const dist = i % 2 === 0 ? 3200 : 3520;
            const t0 = performance.now();
            window.__demo.setCamera({ yaw, pitch: 55, distance: dist, target: { x: tx, y: 660, z: tz } });
            window.__demo.focus(tx, tz);
            const ms = performance.now() - t0;
            const mm = window.__demo.meta();
            const r = mm.regionLayer;
            const st = mm.stats;
            out.push({ ms, r: { rendered: r.rendered, cells: r.cells, provinces: r.provinces, rebuilds: r.rebuilds, lastUpdateMs: r.lastUpdateMs }, stats: { fps: st.fps, drawCalls: st.drawCalls, triangles: st.triangles, geometries: st.geometries, textures: st.textures, programs: st.programs, lines: st.lines, points: st.points, sampleHz: st.sampleHz, sampledAtMs: st.sampledAtMs } });
          }
          const domHas = typeof document !== "undefined" && !!document.getElementById("stats-overlay") && (document.getElementById("stats-overlay").textContent || "").includes("DrawCalls");
          return { base, metaPerCallMs, domHas, sink, steps: out };
        })())`,
      ),
    );
    const samples = perfRaw.steps.map((s) => s.ms);
    const sorted = [...samples].sort((a, b) => a - b);
    const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
    result.perf = {
      base: perfRaw.base,
      p95,
      max: Math.max(...samples),
      steps: perfRaw.steps.map((s, i) => ({ ms: samples[i], ...s.r })),
      metaPerCallMs: perfRaw.metaPerCallMs,
    };
    const l4Stats = perfRaw.steps.map((s) => s.stats);
    const sStart = l4Stats[0] || {};
    const sEnd = l4Stats[l4Stats.length - 1] || {};
    const stFieldsOk = ["drawCalls", "triangles", "lines", "points", "geometries", "textures", "programs", "fps"].every(
      (k) => typeof sEnd[k] === "number" && Number.isFinite(sEnd[k]),
    );
    check(
      "C2b L4 无相机依赖：12 步 rendered=272/cells=256/provinces=16 恒定且 rebuilds=1",
      perfRaw.steps.every((s) => s.r.rendered === 272 && s.r.cells === 256 && s.r.provinces === 16 && s.r.rebuilds === 1),
      perfRaw.steps.map((s) => s.r),
    );
    check("L4 meta().stats 8 fields finite + fps>0 + sampleHz=4", stFieldsOk && sEnd.fps > 0 && sEnd.sampleHz === 4, sEnd);
    check("L4 内存 geometries/textures 不随步数增长(<=初始+10%+8)", Number.isFinite(sStart.geometries) && Number.isFinite(sStart.textures) && sEnd.geometries <= sStart.geometries * 1.1 + 8 && sEnd.textures <= sStart.textures * 1.1 + 8, { start: { g: sStart.geometries, t: sStart.textures }, end: { g: sEnd.geometries, t: sEnd.textures } });
    check("L4 DOM #stats-overlay 含 DrawCalls 且有 4Hz 更新能力", perfRaw.domHas === true);
    check("meta() 单次读取耗时 <=2ms（采样开销）", Number.isFinite(perfRaw.metaPerCallMs) && perfRaw.metaPerCallMs <= 2, { metaPerCallMs: perfRaw.metaPerCallMs });

    await cdp.evalJson(
      "(() => { window.__demo.setCamera({ yaw: 0, pitch: 55, distance: 3200, target: { x: 49100, y: 660, z: 49100 } }); window.__demo.focus(49100, 49100); return true; })()",
    );
    const edgeMeta = JSON.parse(await cdp.evalJson("JSON.stringify(window.__demo.meta() || null)"));
    const er = edgeMeta.regionLayer || {};
    result.edge = er;
    const edgeNums = [er.rendered, er.cells, er.provinces, er.aggregateTiles, er.farBlocks, er.lastUpdateMs];
    check("地图边缘无 NaN 且 rendered===272", edgeNums.every((v) => typeof v === "number" && Number.isFinite(v)) && er.rendered === 272, er);
    check("地图边缘全画 cells=256 / provinces=16", er.cells === 256 && er.provinces === 16, er);


    const l4Delta = requested.slice(reqBeforeL4);
    const allMapAssets = requested.filter((u) => /\/assets\/map\//.test(u));
    const l4Bad = l4Delta.filter((u) => /\/assets\/map\/|\.glb(\?|$)|terrain|assets\/buildings|assets\/destruction/.test(u));
    result.requests = { reqBeforeL4, l4Delta, allMapAssets, l4Bad };
    check("L4 请求无 assets/map、无 building glb、无 terrain", l4Bad.length === 0, l4Bad);
    check("全 session 无 assets/map/*", allMapAssets.length === 0, allMapAssets);

    result.logs = cdp.logs.slice(-12);
    result.ok = result.checks.every((c) => c.ok);
  } catch (e) {
    result.checks.push({ name: "probe error", ok: false, error: String((e && e.stack) || e) });
  } finally {
    try { socket?.close(); } catch { /* ignore */ }
    try { child?.kill(); } catch { /* ignore */ }
    try { server?.close(); } catch { /* ignore */ }
  }
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(result, null, 2), "utf8");
  console.log("REGION_LAYER_PROBE_RESULT " + JSON.stringify(result));
  process.exit(result.ok ? 0 : 1);
}

void main();
