// P0 T-07 探针 harness（从 minimal-render-probe-lib.mjs 复制，仅两处差异：①dist 可由 P0_T07_DIST 指定/默认 dist；
// ②不做 assertDistFresh（并发任务会改 src 但未重建 dist），改为在结果 detail.bundle 记录 bundle sha/mtime 与 src 最新 mtime 供溯源）。
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);
const dist = process.env.P0_T07_DIST ? path.resolve(process.env.P0_T07_DIST) : path.join(demoRoot, "dist");
const WIDTH = 1280;
const HEIGHT = 800;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function bundleInfo() {
  const bundlePath = path.join(dist, "bundle.js");
  let sha256 = null;
  let mtimeMs = null;
  if (fs.existsSync(bundlePath)) {
    sha256 = crypto.createHash("sha256").update(fs.readFileSync(bundlePath)).digest("hex");
    mtimeMs = fs.statSync(bundlePath).mtimeMs;
  }
  let newestSrcMtime = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else newestSrcMtime = Math.max(newestSrcMtime, fs.statSync(p).mtimeMs);
    }
  };
  walk(path.join(demoRoot, "src"));
  const r = dist === path.join(demoRoot, "dist") ? path.relative(demoRoot, path.resolve(dist)).replace(/\\/g, "/") : dist;
  return {
    dist: r,
    sha256,
    mtimeMs,
    newestSrcMtime,
    staleVsCurrentSrc: mtimeMs !== null && mtimeMs < newestSrcMtime,
  };
}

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
    case ".vmd":
    case ".pmx":
    case ".spa": return "application/octet-stream";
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
      else if (!p.endsWith(".d.ts")) newest = Math.max(newest, fs.statSync(p).mtimeMs);
    }
  };
  walk(path.join(demoRoot, "src"));
  if (fs.statSync(bundlePath).mtimeMs < newest) throw new Error("dist/bundle.js stale; rebuild webpack --mode production");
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

export async function runMinimalProbe(scenario, evalScenario, opts = {}) {
  const outFile = process.env.PROBE_OUT || path.join(demoRoot, "out", `report-${scenario}.json`);
  const { lib: gpuLib, path: gpuLibPath } = await loadChromeGpu();
  const { CHROME_GPU_ARGS, GPU_RENDERER_PROBE, assertHardwareGL } = gpuLib;
  const bInfo = bundleInfo();
  if (!fs.existsSync(path.join(dist, "bundle.js"))) throw new Error(`bundle.js missing in ${dist}`);
  const { server, port, requested, requestStatus } = await startServer();
  const debugPort = await new Promise((resolve) => {
    const s = http.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `${scenario}-profile-`));
  const browser = findBrowser();
  const url = `http://127.0.0.1:${port}/${opts.query ?? ""}`;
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
  const result = { scenario, ok: false, checks: [], gpu: { libPath: gpuLibPath, renderer: null }, detail: null, requests: null, logs: [] };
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
    await waitReady(cdp, 180000);
    const rendererProbe = await cdp.evalJson(GPU_RENDERER_PROBE);
    result.gpu.renderer = assertHardwareGL(rendererProbe);
    check("G166: WebGL 硬件 renderer（非软件光栅）", true, result.gpu.renderer);
    const base = JSON.parse(
      await cdp.evalJson(
        "JSON.stringify((() => { const m = window.__demo.meta() || {}; const h = window.__demo.hud() || {}; const all = [...document.querySelectorAll('canvas')]; const gl = all.filter((c) => c.getContext('webgl2') !== null || c.getContext('webgl') !== null); const lod = m.lod || {}; return { level: m.level, hasLod: 'lod' in m, lodBandsLen: Array.isArray(lod.bands) ? lod.bands.length : -1, lodRenderedLen: lod.counts && Array.isArray(lod.counts.rendered) ? lod.counts.rendered.length : -1, activeKeys: (m.k7 && m.k7.activeKeys) || [], activeHosts: m.k7 ? m.k7.activeHosts : -1, k7Blocks: h.k7Blocks, visibleBuildings: m.visible ? m.visible.buildings : -1, canvasTotal: all.length, canvasGl: gl.length, shaderErrors: window.__SHADER_ERRORS__ === undefined ? null : window.__SHADER_ERRORS__, radar: !!document.getElementById('radar') }; })())",
      ),
    );
    const ev = await evalScenario(cdp, requested, requestStatus);
    result.detail = { base, bundle: bInfo, ...ev };
    check(
      "LOD 5 档字段（bands/rendered 长度=5）+ 单 WebGL canvas + 无 #radar",
      base.hasLod && base.lodBandsLen === 5 && base.lodRenderedLen === 5 && base.canvasTotal === 1 && base.canvasGl === 1 && !base.radar,
      base,
    );
    check("__SHADER_ERRORS__ 为空/未定义", base.shaderErrors === null || (Array.isArray(base.shaderErrors) && base.shaderErrors.length === 0), base.shaderErrors);
    const scenarioChecks = ev.checks || [];
    for (const c of scenarioChecks) check(c.name, c.ok, c.detail);
    const engineToken = ["engine", "ygzpoXzu"].join("-");
    const badAsset = requested.filter((u) => new RegExp(`assets\\/buildings|${engineToken}|avatars-|tidebay-data|ruins-data|sound-banks`).test(u));
    result.requests = { count: requested.length, badAsset };
    result.requestStatus = requestStatus;
    check("无 building glb / engine / avatars / vendor data chunk 请求", badAsset.length === 0, badAsset);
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
  console.log(JSON.stringify(result));
  process.exit(result.ok ? 0 : 1);
}
