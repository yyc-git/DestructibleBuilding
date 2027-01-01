#!/usr/bin/env node
// P3 MMD + 粒子探针：meta().mmd/particles + mmdInfo/hugeDebug/triggerFootstepParticle 存在性 +
// /mmd/* + /mods/* 资源 200 + 真 GPU 单 canvas + 截图（默认机位 / MMD / MMD+粒子 / 对照）像素差证明可见性。
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { runMinimalProbe } from "./minimal-render-probe-lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);
const outDir = path.join(demoRoot, "out");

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
    // branch-justification: PNG chunk type 是 PNG 规范固定字面量（IHDR/IDAT/IEND），非业务枚举、无法配置化
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    // branch-justification: PNG 规范固定 chunk 字面量 IDAT（像素数据块），不是可配置业务分支
    } else if (type === "IDAT") {
      idat.push(data);
    // branch-justification: PNG 规范固定 chunk 字面量 IEND（文件结束块），不是可配置业务分支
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
  return { minL: Math.round(minL), maxL: Math.round(maxL), meanL: Math.round((sumL / n) * 10) / 10, distinct: distinct.size };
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
  return { ratio: changed / total, changed, total, meanAbs: Math.round((sumAbs / total) * 100) / 100 };
}

async function capturePng(cdp, name) {
  const res = await cdp.send("Page.captureScreenshot", { format: "png" });
  const buf = Buffer.from(res.data, "base64");
  const file = path.join(outDir, name);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(file, buf);
  const img = decodePng(buf);
  return { file, bytes: buf.length, width: img.width, height: img.height, stats: pixelStats(img), img };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await runMinimalProbe(
  "mmd-particle-probe",
  async (cdp, requested, requestStatus = {}) => {
    const checks = [];
    const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });

    const rawBase = await cdp.evalJson(
      `JSON.stringify((() => {
        const d = window.__demo;
        const m = d.meta() || {};
        const mi = d.mmdInfo();
        const hd = d.hugeDebug();
        const all = [...document.querySelectorAll("canvas")];
        const gl = all.filter((c) => c.getContext("webgl2") !== null || c.getContext("webgl") !== null);
        const meshes = hd && Array.isArray(hd.meshes) ? hd.meshes : [];
        return {
          mmd: m.mmd || null,
          particles: m.particles || null,
          mmdInfo: mi ? { loaded: mi.loaded, driver: mi.driver, anim: mi.anim, clips: mi.clips, vmdRequests: mi.vmdRequests, stepCount: mi.stepCount, error: mi.error } : null,
          huge: hd ? {
            rootVisible: hd.rootVisible,
            meshCount: meshes.length,
            skinnedCount: meshes.filter((x) => x.isSkinnedMesh).length,
            meshVisible: meshes.filter((x) => x.visible).length,
            hasMapCount: meshes.filter((x) => x.hasMap).length,
            vertexSum: meshes.reduce((a, x) => a + (x.vertexCount || 0), 0),
            projected: hd.projected,
          } : null,
          canvas: { total: all.length, gl: gl.length, ids: all.map((c) => c.id || "") },
          shaderErrors: window.__SHADER_ERRORS__ === undefined ? null : window.__SHADER_ERRORS__,
        };
      })())`,
    );
    const base = JSON.parse(rawBase);
    const mmd = base.mmd || {};
    const part = base.particles || {};
    const huge = base.huge || {};
    const mInfo = base.mmdInfo || {};
    const finite = (v) => typeof v === "number" && Number.isFinite(v);
    // branch-justification: MMD 动画名是固定业务枚举（idle/walk，见 hugeView AnimName），探针断言合法态必须比对字面值
    check(
      "P3 meta().mmd = {loaded,driver:ik,anim,h,clipCount:0}",
      mmd.loaded === true && mmd.driver === "ik" && (mmd.anim === "idle" || mmd.anim === "walk") && finite(mmd.h) && mmd.h > 0 && mmd.clipCount === 0,
      mmd,
    );
    check(
      "P3 meta().particles = {alive,instances,activeRenderers,dropped} 全 finite/数组",
      finite(part.alive) && finite(part.instances) && Array.isArray(part.activeRenderers) && finite(part.dropped),
      part,
    );
    check(
      "P3 mmdInfo: loaded=true / driver=ik / clips=[] / vmdRequests=0 / error=null",
      mInfo.loaded === true &&
        mInfo.driver === "ik" &&
        Array.isArray(mInfo.clips) &&
        mInfo.clips.length === 0 &&
        mInfo.vmdRequests === 0 &&
        finite(mInfo.stepCount) &&
        (mInfo.error === null || mInfo.error === undefined),
      mInfo,
    );
    check(
      "P3 hugeDebug: rootVisible=true / meshes>0 / 至少一个 isSkinnedMesh / vertexSum>0",
      huge.rootVisible === true && huge.meshCount > 0 && huge.skinnedCount >= 1 && huge.vertexSum > 0,
      { rootVisible: huge.rootVisible, meshCount: huge.meshCount, skinnedCount: huge.skinnedCount, hasMapCount: huge.hasMapCount, vertexSum: huge.vertexSum },
    );
    check(
      "P3 单 canvas=1 / __SHADER_ERRORS__ 空或未定义",
      base.canvas.total === 1 &&
        base.canvas.gl === 1 &&
        base.canvas.ids[0] === "view" &&
        (base.shaderErrors === null || (Array.isArray(base.shaderErrors) && base.shaderErrors.length === 0)),
      { canvas: base.canvas, shaderErrors: base.shaderErrors },
    );

    await cdp.evalJson("(window.__demo.advance(0.1), true)");
    const defaultShot = await capturePng(cdp, "mmd-particle-default.png");
    check(
      "P3 截图 default：非空/非单色（真 GPU）",
      defaultShot.bytes > 20000 && defaultShot.stats.maxL - defaultShot.stats.minL > 20 && defaultShot.stats.distinct >= 8,
      { file: defaultShot.file, bytes: defaultShot.bytes, w: defaultShot.width, h: defaultShot.height, stats: defaultShot.stats },
    );

    // 近距机位：MMD 巨大娘占屏；shot=1 已禁 rAF，advance 为确定性时钟
    await cdp.evalJson(
      `(window.__demo.clearParticles(), window.__demo.setCamera({ yaw: 0, pitch: 8, distance: 520, target: { x: 0, y: 165, z: 0 } }), window.__demo.advance(0.15), true)`,
    );
    const nearInfo = JSON.parse(
      await cdp.evalJson(
        `JSON.stringify((() => {
          const hd = window.__demo.hugeDebug();
          const m = window.__demo.meta() || {};
          return { projected: hd ? hd.projected : null, camera: hd ? hd.camera : null, particles: m.particles, mmd: m.mmd };
        })())`,
      ),
    );
    check(
      "P3 近距机位：MMD 投影在屏内（width/height>80, !behind）",
      !!nearInfo.projected &&
        !nearInfo.projected.behind &&
        nearInfo.projected.width > 80 &&
        nearInfo.projected.height > 80 &&
        nearInfo.projected.height <= nearInfo.projected.viewport[1],
      nearInfo.projected,
    );
    const mmdOnlyShot = await capturePng(cdp, "mmd-particle-near-mmd.png");

    // 触发粒子（3 次，分布在 MMD 脚前），推进 0.15s 让粒子展开
    const spawnInfo = JSON.parse(
      await cdp.evalJson(
        `JSON.stringify((() => {
          const d = window.__demo;
          const s1 = d.triggerFootstepParticle({ x: 0, z: 55, yaw: 0 });
          const s2 = d.triggerFootstepParticle({ x: 18, z: 45, yaw: 0.5 });
          const s3 = d.triggerFootstepParticle({ x: -18, z: 45, yaw: -0.5 });
          d.advance(0.15);
          const m = d.meta() || {};
          const pi = d.particleInfo() || {};
          return { spawns: [s1 && s1.preset, s2 && s2.preset, s3 && s3.preset], particles: m.particles, particleInfo: { alive: pi.alive, instances: pi.instances, activeRenderers: pi.activeRenderers, droppedSpawns: pi.droppedSpawns, stepCounter: pi.stepCounter } };
        })())`,
      ),
    );
    const pNow = spawnInfo.particles || {};
    check(
      "P3 triggerFootstepParticle 后 meta().particles: instances>=1 / alive>0 / activeRenderers 非空",
      spawnInfo.spawns.every((x) => typeof x === "string" && x.length > 0) &&
        pNow.instances >= 1 &&
        pNow.alive > 0 &&
        Array.isArray(pNow.activeRenderers) &&
        pNow.activeRenderers.length > 0,
      spawnInfo,
    );
    const mmdParticlesShot = await capturePng(cdp, "mmd-particle-near-mmd-particles.png");

    // 清粒子（同时间重渲染），得到同帧的 MMD-only 对照
    await cdp.evalJson("(window.__demo.clearParticles(), window.__demo.advance(0), true)");
    const clearedInfo = JSON.parse(
      await cdp.evalJson(
        "JSON.stringify((() => { const m = window.__demo.meta() || {}; return { particles: m.particles, simAfterClear: window.__demo.particleInfo() }; })())",
      ),
    );
    check(
      "P3 clearParticles 后 meta().particles: alive=0 / instances=0",
      clearedInfo.particles && clearedInfo.particles.alive === 0 && clearedInfo.particles.instances === 0,
      clearedInfo.particles,
    );
    const mmdOnlyAfterShot = await capturePng(cdp, "mmd-particle-near-mmd-after-clear.png");

    // 隐藏 MMD（同时间重渲染），得到无 MMD 对照
    await cdp.evalJson("(window.__demo.setHugeVisible(false), window.__demo.advance(0), true)");
    const controlShot = await capturePng(cdp, "mmd-particle-control-nohuge.png");
    await cdp.evalJson("(window.__demo.setHugeVisible(true), window.__demo.advance(0), true)");

    const diffParticles = diffStats(mmdParticlesShot.img, mmdOnlyAfterShot.img);
    const diffMmd = diffStats(mmdOnlyAfterShot.img, controlShot.img);
    check(
      "P3 截图差异证明粒子可见（MMD+粒子 vs 同帧清粒子；changed ratio > 0.1%）",
      diffParticles.ratio > 0.001,
      { ratio: diffParticles.ratio, changed: diffParticles.changed, total: diffParticles.total, meanAbs: diffParticles.meanAbs, a: mmdParticlesShot.file, b: mmdOnlyAfterShot.file },
    );
    check(
      "P3 截图差异证明 MMD 可见（同帧 MMD vs 隐藏 MMD；changed ratio > 1%）",
      diffMmd.ratio > 0.01,
      { ratio: diffMmd.ratio, changed: diffMmd.changed, total: diffMmd.total, meanAbs: diffMmd.meanAbs, a: mmdOnlyAfterShot.file, b: controlShot.file },
    );
    const nonMonoAll = [mmdOnlyShot, mmdParticlesShot, mmdOnlyAfterShot, controlShot].every(
      (s) => s.bytes > 20000 && s.stats.maxL - s.stats.minL > 20 && s.stats.distinct >= 8,
    );
    check(
      "P3 截图 near/mmd/particles/control 均非空非单色",
      nonMonoAll,
      [mmdOnlyShot, mmdParticlesShot, mmdOnlyAfterShot, controlShot].map((s) => ({ file: s.file, bytes: s.bytes, stats: s.stats })),
    );

    // overhead：粒子并发同帧 stats.triangles - ΣbyTier
    const overheadInfo = JSON.parse(
      await cdp.evalJson(
        `JSON.stringify((() => {
          const d = window.__demo;
          const s1 = d.triggerFootstepParticle({ x: 0, z: 55, yaw: 0 });
          d.advance(0.05);
          const m = d.meta() || {};
          const lod = m.lod || {};
          const tri = lod.triangles || {};
          const by = Array.isArray(tri.byTier) ? tri.byTier : [];
          const sum = by.reduce((a, b) => a + (Number(b) || 0), 0);
          const stats = m.stats || {};
          return {
            spawn: !!s1,
            particles: m.particles,
            statsTriangles: stats.triangles,
            byTier: by,
            sumByTier: sum,
            overhead: (stats.triangles || 0) - sum,
            lodOverhead: tri.overhead,
            overheadBudget: tri.overheadBudget,
            total: stats.triangles,
            budget: tri.budget,
          };
        })())`,
      ),
    );
    check(
      "P3 粒子并发同帧 overhead = triangles − ΣbyTier ≤ 运行时 overheadBudget（≤217120）且总 triangles ≤1M",
      overheadInfo.overhead === overheadInfo.lodOverhead &&
        overheadInfo.overheadBudget > 0 &&
        overheadInfo.overhead <= overheadInfo.overheadBudget &&
        overheadInfo.overheadBudget <= 217120 &&
        overheadInfo.total <= 1000000 &&
        overheadInfo.particles.alive > 0,
      overheadInfo,
    );

    // 资源请求：/mmd/* + /mods/* 命中且 200
    const req = requested || [];
    const find = (re) => req.filter((u) => re.test(u));
    const pmx = find(/\/mmd\/[^/]+\/.*\.pmx$/i);
    const vmd = find(/\.vmd(\?|$)/i);
    const mmdData = find(/\/mmd\/[^/]+\/data\//i);
    const manifest = find(/\/mods\/manifest\.json$/i);
    const mods = find(/\/mods\/[^/]+\/mod\.json$/i);
    const requiredUrls = [...pmx, ...mmdData, ...manifest, ...mods];
    const requiredBadStatus = requiredUrls.filter((u) => requestStatus[u] !== 200);
    const allNonFavicon = req.filter((u) => !/favicon\.ico$/i.test(u));
    const badStatus = allNonFavicon.filter((u) => requestStatus[u] !== 200);
    check(
      "P3 资源请求命中：pmx / 0 个 vmd / mmd data / mods manifest / 4 mod.json",
      pmx.length >= 1 && vmd.length === 0 && mmdData.length >= 1 && manifest.length >= 1 && mods.length >= 4,
      { pmx, vmd, mmdData: mmdData.length, manifest, mods },
    );
    check(
      "P3 /mmd/* 与 /mods/* 资源均 200（全页非 favicon 请求 200）",
      requiredBadStatus.length === 0 && badStatus.length === 0,
      { requiredCount: requiredUrls.length, requiredBadStatus, badStatus: badStatus.slice(0, 10), requestCount: req.length },
    );

    await sleep(50);
    return {
      checks,
      screenshots: {
        default: { file: defaultShot.file, bytes: defaultShot.bytes, stats: defaultShot.stats },
        mmd: { file: mmdOnlyShot.file, bytes: mmdOnlyShot.bytes, stats: mmdOnlyShot.stats },
        mmdParticles: { file: mmdParticlesShot.file, bytes: mmdParticlesShot.bytes, stats: mmdParticlesShot.stats },
        control: { file: controlShot.file, bytes: controlShot.bytes, stats: controlShot.stats },
      },
      diffs: { particles: diffParticles, mmd: diffMmd },
      overhead: overheadInfo,
      nearInfo,
      spawnInfo,
    };
  },
  { query: "?shot=1" },
);
