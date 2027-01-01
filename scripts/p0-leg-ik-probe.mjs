// P0 复现探针 SF-1 A：leg IK 是否被解算
// esbuild 打包 p0-leg-ik-entry.ts（真实 loadBaixi + HugeView）→ headless Chrome/CDP 跑真实资源 → 断言
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { CHROME_GPU_ARGS, assertHardwareGLViaSend } from "./chrome-gpu.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);
const publicDir = path.join(demoRoot, "public");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".pmx": "application/octet-stream",
  ".vmd": "application/octet-stream",
};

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

async function bundleEntry(tmpDir) {
  const outFile = path.join(tmpDir, "p0-bundle.js");
  await build({
    entryPoints: [path.join(here, "p0-leg-ik-entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2020",
    outfile: outFile,
    logLevel: "silent",
  });
  const indexHtml = fs.readFileSync(path.join(demoRoot, "index.html"), "utf8");
  const p0Html = indexHtml.replace("</body>", '<script src="/p0-bundle.js"></script></body>');
  fs.writeFileSync(path.join(tmpDir, "p0.html"), p0Html);
  return outFile;
}

function startServer(tmpDir) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "/p0.html" : urlPath;
    const base = rel === "/p0.html" || rel === "/p0-bundle.js" ? tmpDir : publicDir;
    const file = path.join(base, path.normalize(rel).replace(/^([/\\])+/, ""));
    const relCheck = path.relative(base, file);
    if (relCheck.startsWith("..") || path.isAbsolute(relCheck) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

async function waitJsonList(debugPort) {
  for (let i = 0; i < 200; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const list = await res.json();
      // branch-justification: Chrome DevTools /json/list target type is an external CDP protocol literal ('page'); cannot be config-driven in demo scope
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
      if (msg.id != null) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
        else entry.resolve(msg.result);
        return;
      }
      if (msg.method === "Runtime.exceptionThrown") {
        this.logs.push(
          `exception: ${msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text}`,
        );
      }
      if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        this.logs.push(`console.error: ${msg.params.args?.map((a) => a.value ?? a.description).join(" ")}`);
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
    const result = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      const text = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
      throw new Error(`evaluate failed: ${text}`);
    }
    return result.result.value;
  }
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p0-leg-ik-"));
  await bundleEntry(tmpDir);
  const { server, port } = await startServer(tmpDir);
  const debugPort = await new Promise((resolve) => {
    const s = http.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "p0-leg-ik-profile-"));
  const browser = findBrowser();
  const child = spawn(
    browser,
    [
      "--headless=new",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      ...CHROME_GPU_ARGS,
      "--window-size=800,600",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let socket;
  let result = null;
  try {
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
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/p0.html` });
    const start = Date.now();
    while (Date.now() - start < 180000) {
      const raw = await cdp.evalJson("JSON.stringify(window.__p0 || null)");
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed) {
        result = parsed;
        break;
      }
      await sleep(250);
    }
    if (!result) result = { ok: false, error: `timeout; logs=${cdp.logs.join(" | ")}` };
  } finally {
    try {
      if (socket) socket.close();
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

  console.log(`P0_IK_RESULT ${JSON.stringify(result)}`);
  if (!result.ok) {
    console.log(`P0_IK_ERROR ${result.error}`);
    process.exit(1);
  }

  const checks = [
    ["coreBonesMissing", 0, (result.missingBones || []).length, "==", (a, b) => a === b],
    ["ikDefsCount", 2, (result.ikSummary || []).length, ">=", (a, b) => a >= b],
    ["legIkTargets", 2, (result.ikSummary || []).filter((ik) => ik.target.includes("足")).length, ">=", (a, b) => a >= b],
    ["driver", "ik", result.driver, "==", (a, b) => a === b],
    ["vmdRequests", 0, (result.vmdRequests || []).length, "==", (a, b) => a === b],
    ["blinkAvailable", false, result.blinkAvailable, "==", (a, b) => a === b],
    ["drivenMotion", 0.5, result.drivenMotion, ">", (a, b) => a > b],
    ["walkLegResidualMax", 2.0, result.legResidualMax, "<", (a, b) => a < b],
    ["idleLegResidualMax", 2.0, result.legResidualIdleMax, "<", (a, b) => a < b],
    ["scaledLegResidualMax", (2.0 * 150) / 44, result.legResidualScaledMax, "<", (a, b) => a < b],
  ];
  let failed = 0;
  for (const [name, expected, actual, op, fn] of checks) {
    const pass = fn(actual, expected);
    console.log(`[CHECK] ${name}: Expected ${op} ${expected} Received ${actual} => ${pass ? "PASS" : "FAIL"}`);
    if (!pass) failed += 1;
  }
  console.log(`P0_IK_SUMMARY ${JSON.stringify({ passed: checks.length - failed, failed })}`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.log(`P0_IK_ERROR ${String((e && e.stack) || e)}`);
  process.exit(1);
});
