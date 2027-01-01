/**
 * chrome-gpu.mjs —— headless Chrome/Edge 截图 / 探针 / 基准 / 快照的 **GPU 纪律（唯一真源）**
 *
 * 🔴 纪律（2026-12-24 设计决策，原话「不准兜底啊靠！要直接报错」）：
 *   1. headless 一律走**真 GPU**：`CHROME_GPU_ARGS`（ANGLE + D3D11 + 禁软件光栅）。
 *   2. **禁 SwiftShader / 软件渲染兜底** —— 不是 warning、不是 fallback：
 *      连上 CDP 之后第一件事就探 WebGL renderer，探到软件渲染 / 无 WebGL → 直接 throw（进程非 0 退出）。
 *
 * 背景（2026-12-24 实测）：
 *   全仓 shot/probe 脚本曾带 `--enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader`，
 *   把 three.js WebGL 强制压到 CPU 软件光栅 —— `chrome --type=gpu-process` 5 秒烧 127 秒 CPU（2543%）。
 *   实测本机 headless=new 默认即拿 `ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU, Direct3D11)` + WebGL 2.0，
 *   swiftshader 从来不是「这台机拿不到 GPU」逼出来的，是从初版复制下来的惯性。
 *
 * 用法（raw CDP，send 返回 msg.result 或值）：
 *   import { CHROME_GPU_ARGS, GPU_RENDERER_PROBE, assertHardwareGL } from "./chrome-gpu.mjs";
 *   spawn(browser, ["--headless=new", ...CHROME_GPU_ARGS, ...]);
 *   await assertHardwareGLViaSend((m, p) => cdp.send(m, p));          // or assertHardwareGLEvalJson(evalJson)
 * 用法（playwright）：
 *   assertHardwareGL(await page.evaluate(GPU_RENDERER_PROBE));
 */

/** headless Chrome/Edge 的真 GPU 启动参数（禁软件光栅：GPU 不可用 → WebGL 建不起来 → 脚本报错，而不是悄悄降级） */
export const CHROME_GPU_ARGS = Object.freeze([
  "--use-gl=angle",
  "--use-angle=d3d11",
  "--disable-software-rasterizer",
]);

/** 页面内取 WebGL renderer 字符串的表达式（返回 string；无 WebGL/无扩展时返回 NO_WEBGL / NO_EXT） */
export const GPU_RENDERER_PROBE =
  '(() => { try { const c = document.createElement("canvas"); const gl = c.getContext("webgl2") || c.getContext("webgl"); if (!gl) return "NO_WEBGL"; const e = gl.getExtension("WEBGL_debug_renderer_info"); return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : "NO_EXT"; } catch (err) { return "ERR:" + String(err); } })()';

const SOFTWARE_RE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/**
 * 断言 WebGL renderer 是硬件 GPU（非软件渲染）。软件渲染 / 无 WebGL → throw（直接报错，不兜底）。
 * @param {unknown} renderer GPU_RENDERER_PROBE 的返回值
 * @returns {string} 合法的 renderer 字符串
 */
export function assertHardwareGL(renderer) {
  const s = String(renderer ?? "").trim();
  if (s === "" || s === "NO_WEBGL" || s === "NO_EXT" || s.startsWith("ERR:")) {
    throw new Error(
      `[chrome-gpu] WebGL 不可用（renderer=${s || "空"}）：截图/探针必须走真 GPU，禁软件渲染兜底。请检查显卡/驱动与 CHROME_GPU_ARGS。`,
    );
  }
  if (SOFTWARE_RE.test(s)) {
    throw new Error(
      `[chrome-gpu] 检测到软件渲染（renderer=${s}）：禁 SwiftShader 兜底，截图/探针必须在真 GPU 上跑。`,
    );
  }
  return s;
}

/**
 * 通过 CDP `send(method, params)` 断言硬件 GPU。
 * 兼容两种返回形状：`{ result: { result: { value } } }`（send 返回 msg.result）与直接 `{ result: { value } }` / 裸值。
 * @param {(method: string, params?: object) => Promise<any>} send
 */
export async function assertHardwareGLViaSend(send) {
  const res = await send("Runtime.evaluate", { expression: GPU_RENDERER_PROBE, returnByValue: true });
  let value;
  if (res && typeof res === "object" && res.result && typeof res.result === "object" && "value" in res.result) {
    value = res.result.value;
  } else if (res && typeof res === "object" && "value" in res) {
    value = res.value;
  } else {
    value = res;
  }
  return assertHardwareGL(value);
}

/** 通过 `evalJson(expression) => value`（多数 demos 的 Cdp 类）断言硬件 GPU */
export async function assertHardwareGLEvalJson(evalJson) {
  return assertHardwareGL(await evalJson(GPU_RENDERER_PROBE));
}
