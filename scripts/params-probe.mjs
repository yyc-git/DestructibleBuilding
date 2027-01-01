#!/usr/bin/env node
// TASK 参数 HUD 探针（真 GPU）：#params-hud 4 行 DOM / __demo.params() / ?style=&seed= /
// 截图非空 + 风格像素差。不占 demo/7106（随机端口），不调用视觉模型。
// branch-justification: ①CDP /json/list 的 target.type 与 Runtime 事件的 type 是协议枚举（page/error）；
//   ②PNG chunk type（IHDR/IDAT/IEND）是 PNG 规范固定字面量；均无法配置化。
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);
const dist = path.join(demoRoot, "dist");
const outDir = path.join(demoRoot, "out");
const repoRoot = demoRoot;
const WIDTH = 1200;
const HEIGHT = 800;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!fs.existsSync(path.join(dist, "index.html"))) {
  console.error("dist/index.html missing: run webpack --mode production first");
  process.exit(1);
}

async function loadChromeGpu() {
  const candidates = [
    path.join(demoRoot, "scripts/chrome-gpu.mjs"),
    path.join(demoRoot, "scripts/chrome-gpu.mjs"),
  ];
  for (const p of candidates) if (fs.existsSync(p)) return import(pathToFileURL(p).href);
  throw new Error("[chrome-gpu] chrome-gpu.mjs not found: " + candidates.join(" | "));
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".bmp": "image/bmp",
  ".spa": "application/octet-stream",
  ".pmx": "application/octet-stream",
  ".vmd": "application/octet-stream",
};

function startServer() {
  const server = http.createServer((req, res) => {
    let rel = decodeURIComponent((req.url || "/").split("?")[0]);
    if (rel === "/") rel = "/index.html";
    const file = path.join(dist, rel);
    const check = path.relative(dist, file);
    if (check.startsWith("..") || path.isAbsolute(check) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "cache-control": "no-store",
    });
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
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error("no Chrome/Edge found");
}

function freePort() {
  return new Promise((resolve) => {
    const s = http.createServer();
    s.listen(0, "127.0.0.1", () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

async function waitJsonList(debugPort) {
  for (let i = 0; i < 200; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* retry */
    }
    await sleep(150);
  }
  throw new Error("browser page target not ready");
}

function makeClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let seq = 0;
  const pending = new Map();
  const logs = [];
  const pausedRequests = [];
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === "Fetch.requestPaused") pausedRequests.push(msg.params);
    if (msg.method === "Runtime.exceptionThrown") {
      logs.push("exception: " + (msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text));
    }
    if (msg.method === "Runtime.consoleAPICalled") {
      const pLevel = msg.params?.type;
      if (pLevel === "error") {
        logs.push("console.error: " + (msg.params?.args || []).map((a) => a.value ?? a.description).join(" "));
      }
    }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  });
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", (e) => reject(e));
  });
  return {
    logs,
    pausedRequests,
    async send(method, params = {}) {
      await opened;
      const id = ++seq;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    close() {
      ws.close();
    },
  };
}

async function evaluate(client, expression) {
  const res = await client.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.exceptionDetails) {
    throw new Error(
      "JS exception: " + (res.exceptionDetails.exception?.description || JSON.stringify(res.exceptionDetails)),
    );
  }
  return res.result.value;
}

async function waitUntil(client, expression, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await evaluate(client, expression)) === true) return;
    } catch {
      /* navigation can destroy execution context; retry */
    }
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${label}`);
}

function expectedArena(p) {
  const primary = p.primary;
  if (!primary) return "-";
  return `style=${primary.style} variant=${primary.variant} design=${primary.design} partitions=${primary.partitions} furniture=${primary.furniture}`;
}

function expectedPrimary(p) {
  const primary = p.primary;
  if (!primary) return `blocks=${p.blocks}`;
  return `kind=${primary.kind || "-"} floors=${primary.floors} blocks=${p.blocks}`;
}

function decodePng(buf) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(sig)) throw new Error("not a PNG");
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
  }
  if (bitDepth !== 8 || interlace !== 0) throw new Error(`unsupported PNG bitDepth=${bitDepth} interlace=${interlace}`);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0;
  if (!channels) throw new Error(`unsupported PNG colorType=${colorType}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  let rp = 0;
  for (let y = 0; y < height; y += 1) {
    const ft = raw[rp++];
    const row = y * stride;
    const prev = row - stride;
    for (let x = 0; x < stride; x += 1) {
      const rawByte = raw[rp++];
      const a = x >= channels ? out[row + x - channels] : 0;
      const b = y > 0 ? out[prev + x] : 0;
      const c = y > 0 && x >= channels ? out[prev + x - channels] : 0;
      let val;
      if (ft === 0) val = rawByte;
      else if (ft === 1) val = rawByte + a;
      else if (ft === 2) val = rawByte + b;
      else if (ft === 3) val = rawByte + ((a + b) >> 1);
      else if (ft === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        val = rawByte + pr;
      } else throw new Error(`bad PNG filter ${ft}`);
      out[row + x] = val & 0xff;
    }
  }
  return { width, height, channels, stride, data: out };
}

function rgbAt(img, x, y) {
  const o = y * img.stride + x * img.channels;
  if (img.channels === 1) return [img.data[o], img.data[o], img.data[o]];
  if (img.channels === 2) return [img.data[o], img.data[o], img.data[o]];
  return [img.data[o], img.data[o + 1], img.data[o + 2]];
}

function pixelStats(img) {
  let minL = 255;
  let maxL = 0;
  let sumL = 0;
  let n = 0;
  const distinct = new Set();
  const step = Math.max(1, Math.floor((img.width * img.height) / 6000));
  for (let i = 0; i < img.width * img.height; i += step) {
    const x = i % img.width;
    const y = Math.floor(i / img.width);
    const [r, g, b] = rgbAt(img, x, y);
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (l < minL) minL = l;
    if (l > maxL) maxL = l;
    sumL += l;
    n += 1;
    distinct.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
  }
  return {
    minL: Math.round(minL),
    maxL: Math.round(maxL),
    meanL: Math.round((sumL / n) * 10) / 10,
    distinct: distinct.size,
  };
}

function diffStats(a, b) {
  if (a.width !== b.width || a.height !== b.height) throw new Error("dimension mismatch");
  let changed = 0;
  let total = 0;
  let sumAbs = 0;
  const step = Math.max(1, Math.floor((a.width * a.height) / 40000));
  for (let i = 0; i < a.width * a.height; i += step) {
    const x = i % a.width;
    const y = Math.floor(i / a.width);
    const [r1, g1, b1] = rgbAt(a, x, y);
    const [r2, g2, b2] = rgbAt(b, x, y);
    const d = Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);
    if (d > 24) changed += 1;
    sumAbs += d;
    total += 1;
  }
  return { ratio: Math.round((changed / total) * 10000) / 10000, changed, total, meanAbs: Math.round((sumAbs / total) * 100) / 100 };
}

async function capturePng(client, name) {
  const res = await client.send("Page.captureScreenshot", { format: "png" });
  const buf = Buffer.from(res.data, "base64");
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, name);
  fs.writeFileSync(file, buf);
  const img = decodePng(buf);
  return { file, bytes: buf.length, width: img.width, height: img.height, stats: pixelStats(img), img };
}

const { CHROME_GPU_ARGS, assertHardwareGLViaSend } = await loadChromeGpu();
const { server, port } = await startServer();
const debugPort = await freePort();
const userDataDir = path.join(os.tmpdir(), `params-probe-${process.pid}-${Date.now()}`);
fs.mkdirSync(userDataDir, { recursive: true });
const browser = spawn(
  findBrowser(),
  [
    "--headless=new",
    ...CHROME_GPU_ARGS,
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${WIDTH},${HEIGHT}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--hide-scrollbars",
    "about:blank",
  ],
  { stdio: "ignore" },
);

const results = [];
const fail = [];
let client = null;
let exitCode = 0;
const detail = {};

async function goto(query, predicate, label) {
  await client.send("Page.navigate", { url: `http://127.0.0.1:${port}/index.html${query}` });
  await waitUntil(client, predicate, 90000, label);
}

async function snapshot() {
  return JSON.parse(
    await evaluate(
      client,
      `JSON.stringify({
        url: location.search,
        rows: document.querySelectorAll("#params-hud .param-row").length,
        dataParams: document.querySelectorAll("#params-hud [data-param]").length,
        district: document.getElementById("hud-district")?.textContent,
        seed: document.getElementById("hud-seed")?.textContent,
        arena: document.getElementById("hud-arena-params")?.textContent,
        primary: document.getElementById("hud-primary-params")?.textContent,
        controls: {
          styleTag: document.getElementById("param-style")?.tagName || null,
          styleOptions: [...document.querySelectorAll("#param-style option")].map((o) => o.value),
          seedType: document.getElementById("param-seed")?.type || null,
          seedValue: document.getElementById("param-seed")?.value || null,
          applyTag: document.getElementById("param-apply")?.tagName || null,
          textareaCount: document.querySelectorAll("textarea").length,
        },
        params: window.__demo.params(),
        meta: (() => { const m = window.__demo.meta() || {}; return { seed: m.seed, style: m.style, level: m.level }; })(),
        hud: (() => { const h = window.__demo.hud() || {}; return { style: h.style, buildingsVisible: h.buildingsVisible }; })(),
        visible: window.__demo.visibleBuildingCount(),
        canvasTotal: document.querySelectorAll("canvas").length,
        shaderErrors: window.__SHADER_ERRORS__ === undefined ? null : window.__SHADER_ERRORS__,
      })`,
    ),
  );
}

function checkSnap(label, s) {
  if (s.rows === 4 && s.dataParams === 4) {
    if (!results.includes("PARAMS_DOM=OK")) results.push("PARAMS_DOM=OK");
  } else {
    fail.push(`PARAMS_DOM rows=${s.rows} dataParams=${s.dataParams}`);
  }
  if (!s.params) {
    fail.push(`${label}_PARAMS_NULL`);
    return;
  }
  const arenaWant = expectedArena(s.params);
  const primaryWant = expectedPrimary(s.params);
  if (
    s.district === s.params.district &&
    s.seed === String(s.params.seed) &&
    s.arena === arenaWant &&
    s.primary === primaryWant
  ) {
    if (!results.includes("PARAMS_FMT=OK")) results.push("PARAMS_FMT=OK");
  } else {
    fail.push(
      `${label}_PARAMS_FMT dom=(${s.district},${s.seed},${JSON.stringify(s.arena)},${JSON.stringify(s.primary)}) want=(${s.params.district},${s.params.seed},${JSON.stringify(arenaWant)},${JSON.stringify(primaryWant)})`,
    );
  }
  if (s.canvasTotal !== 1) fail.push(`${label}_CANVAS canvasTotal=${s.canvasTotal}`);
  if (!(s.shaderErrors === null || (Array.isArray(s.shaderErrors) && s.shaderErrors.length === 0))) {
    fail.push(`${label}_SHADER_ERRORS=${JSON.stringify(s.shaderErrors)}`);
  }
}

try {
  const wsUrl = await waitJsonList(debugPort);
  client = makeClient(wsUrl);
  await client.send("Page.enable");
  await client.send("Runtime.enable");
  await client.send("Emulation.setDeviceMetricsOverride", {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 1,
    mobile: false,
  });

  // F4：用 Fetch 暂停 mods/manifest.json（boot 首个 fetch），保证在 ready=false 窗口采样 params()===null
  await client.send("Fetch.enable", {
    patterns: [{ urlPattern: "*mods/manifest.json*", requestStage: "Request" }],
  });
  await client.send("Page.navigate", { url: `http://127.0.0.1:${port}/index.html?shot=1` });
  const pauseDeadline = Date.now() + 20000;
  while (client.pausedRequests.length === 0 && Date.now() < pauseDeadline) await sleep(10);
  if (client.pausedRequests.length === 0) throw new Error("mods/manifest.json request was not paused");
  const early = JSON.parse(
    await evaluate(
      client,
      `JSON.stringify({
        has: !!window.__demo,
        ready: !!(window.__demo && window.__demo.ready),
        params: window.__demo && typeof window.__demo.params === "function" ? window.__demo.params() : "missing",
      })`,
    ),
  );
  detail.preReady = early;
  if (early.has === true && early.ready === false && early.params === null) {
    results.push("PARAMS_PRE_READY_NULL=OK");
  } else {
    fail.push(`PARAMS_PRE_READY_NULL got ${JSON.stringify(early)}`);
  }
  const paused = client.pausedRequests.shift();
  await client.send("Fetch.continueRequest", { requestId: paused.requestId });
  await client.send("Fetch.disable");
  await waitUntil(
    client,
    'Boolean(window.__demo && window.__demo.ready && location.search.includes("shot=1"))',
    90000,
    "default ready",
  );
  const glRenderer = await assertHardwareGLViaSend((m, p) => client.send(m, p));
  results.push(`GPU=${glRenderer}`);

  const base = await snapshot();
  detail.default = base;
  checkSnap("DEFAULT", base);
  if (
    base.params &&
    base.params.district === "bay" &&
    base.params.seed === 20261217 &&
    base.meta.seed === 20261217 &&
    base.meta.style === "bay" &&
    base.hud.style === "bay" &&
    base.params.primary !== null &&
    base.params.blocks > 0 &&
    base.visible > 0 &&
    base.params.blocks === base.visible &&
    base.url === "?shot=1"
  ) {
    results.push("DEFAULT_OK");
  } else {
    fail.push(`DEFAULT expected bay/20261217 with primary+visible blocks, got ${JSON.stringify(base)}`);
  }

  const ctl = base.controls;
  if (
    ctl &&
    ctl.styleTag === "SELECT" &&
    ctl.styleOptions.join(",") === "bay,sakura,neon" &&
    ctl.seedType === "number" &&
    ctl.seedValue === "20261217" &&
    ctl.applyTag === "BUTTON" &&
    ctl.textareaCount === 0
  ) {
    results.push("PARAMS_CONTROLS_DOM=OK");
  } else {
    fail.push(`PARAMS_CONTROLS_DOM got ${JSON.stringify(ctl)}`);
  }

  const bayShot = await capturePng(client, "params-bay.png");
  detail.bayShot = { file: bayShot.file, bytes: bayShot.bytes, stats: bayShot.stats };
  if (bayShot.bytes > 5000 && bayShot.stats.distinct >= 8 && bayShot.stats.maxL - bayShot.stats.minL >= 20) {
    results.push("SHOT_BAY_NONEMPTY=OK");
  } else {
    fail.push(`SHOT_BAY blank/suspicious bytes=${bayShot.bytes} stats=${JSON.stringify(bayShot.stats)}`);
  }

  await goto(
    "?shot=1&style=sakura&seed=7",
    'Boolean(location.search.includes("style=sakura") && location.search.includes("seed=7") && window.__demo && window.__demo.ready)',
    "sakura seed=7 ready",
  );
  const sakura = await snapshot();
  detail.sakura = sakura;
  checkSnap("SAKURA", sakura);
  if (
    sakura.params &&
    sakura.params.district === "sakura" &&
    sakura.meta.style === "sakura" &&
    sakura.hud.style === "sakura" &&
    sakura.district === "sakura" &&
    sakura.params.primary !== null
  ) {
    results.push("STYLE_URL=OK");
  } else {
    fail.push(`STYLE_URL mismatch got ${JSON.stringify(sakura)}`);
  }
  if (
    sakura.params &&
    sakura.params.seed === 7 &&
    sakura.meta.seed === 7 &&
    sakura.seed === "7"
  ) {
    results.push("SEED_URL=OK");
  } else {
    fail.push(`SEED_URL mismatch got ${JSON.stringify(sakura)}`);
  }
  if (
    sakura.params &&
    sakura.params.blocks > 0 &&
    sakura.visible > 0 &&
    sakura.params.blocks === sakura.visible
  ) {
    results.push("SEED_LOD=OK");
  } else {
    fail.push(
      `SEED_LOD blocks=${sakura.params && sakura.params.blocks} visible=${sakura.visible} got ${JSON.stringify(sakura)}`,
    );
  }

  await sleep(250);
  const sakuraShot = await capturePng(client, "params-sakura.png");
  detail.sakuraShot = { file: sakuraShot.file, bytes: sakuraShot.bytes, stats: sakuraShot.stats };
  if (!(sakuraShot.bytes > 5000 && sakuraShot.stats.distinct >= 8 && sakuraShot.stats.maxL - sakuraShot.stats.minL >= 20)) {
    fail.push(`SHOT_SAKURA blank/suspicious bytes=${sakuraShot.bytes} stats=${JSON.stringify(sakuraShot.stats)}`);
  }
  const bayVsSakura = diffStats(bayShot.img, sakuraShot.img);
  detail.bayVsSakura = bayVsSakura;
  if (bayVsSakura.ratio > 0.01) results.push("PARAMS_SHOT=OK");
  else fail.push(`PARAMS_SHOT diff too small bayVsSakura=${JSON.stringify(bayVsSakura)}`);

  await goto(
    "?shot=1&style=neon",
    'Boolean(location.search.includes("style=neon") && window.__demo && window.__demo.ready)',
    "neon default seed ready",
  );
  const neon = await snapshot();
  detail.neon = neon;
  checkSnap("NEON", neon);
  if (
    neon.params &&
    neon.params.district === "neon" &&
    neon.params.seed === 20261217 &&
    neon.meta.seed === 20261217 &&
    neon.hud.style === "neon" &&
    neon.params.primary !== null &&
    neon.params.blocks > 0 &&
    neon.visible > 0 &&
    neon.params.blocks === neon.visible
  ) {
    results.push("STYLE_DEFAULT_SEED=OK");
  } else {
    fail.push(`STYLE_DEFAULT_SEED mismatch got ${JSON.stringify(neon)}`);
  }

  await goto(
    "?shot=1",
    'Boolean(window.__demo && window.__demo.ready && location.search.includes("shot=1"))',
    "reset for controls apply",
  );
  await evaluate(
    client,
    `(() => {
      const sel = document.getElementById("param-style");
      const inp = document.getElementById("param-seed");
      const btn = document.getElementById("param-apply");
      if (!sel || !inp || !btn) return false;
      sel.value = "sakura";
      inp.value = "7";
      btn.click();
      return true;
    })()`,
  );
  await waitUntil(
    client,
    'location.search.includes("style=sakura") && location.search.includes("seed=7") && location.search.includes("shot=1") && Boolean(window.__demo && window.__demo.ready)',
    90000,
    "controls apply navigation",
  );
  const afterApply = await snapshot();
  detail.afterApply = afterApply;
  checkSnap("CONTROLS", afterApply);
  if (
    afterApply.params &&
    afterApply.params.district === "sakura" &&
    afterApply.params.seed === 7 &&
    afterApply.district === "sakura" &&
    afterApply.seed === "7" &&
    afterApply.meta &&
    afterApply.meta.seed === 7 &&
    afterApply.params.blocks > 0 &&
    afterApply.visible > 0 &&
    afterApply.url.includes("shot=1")
  ) {
    results.push("PARAMS_CONTROLS=OK");
  } else {
    fail.push(`PARAMS_CONTROLS mismatch got ${JSON.stringify(afterApply)}`);
  }

  const errors = JSON.parse(await evaluate(client, "JSON.stringify(window.__demo ? (window.__demo.meta && window.__demo.meta()) : null)"));
  detail.metaLoaded = !!errors;
  if (client.logs.length > 0) fail.push(`console_errors=${JSON.stringify(client.logs.slice(0, 5))}`);
  else results.push("CONSOLE_CLEAN=OK");
} catch (err) {
  fail.push(`EXC=${err && err.stack ? err.stack : String(err)}`);
} finally {
  try {
    client?.close();
  } catch {
    /* ignore */
  }
  try {
    browser.kill();
  } catch {
    /* ignore */
  }
  server.close();
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  path.join(outDir, "report-params-probe.json"),
  JSON.stringify({ results, fail, detail }, null, 2),
  "utf8",
);

if (fail.length > 0) {
  console.log(`PROBE_FAIL=${fail.join(" | ")}`);
  exitCode = 1;
} else {
  console.log(results.join(" "));
}
process.exit(exitCode);
