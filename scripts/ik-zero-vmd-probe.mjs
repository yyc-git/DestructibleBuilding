#!/usr/bin/env node
// TASK A3（选 B）：官方 three MMDLoader 只加载 PMX；零 VMD 新口径：
//  硬门禁：src/** 无 vmd/loadAnimation/.vmd + 运行期 CDP 请求 .vmd=0 + mmdInfo/meta 零 VMD 契约
//  记录：官方 MMDLoader.js 携带的 VMD 解析/loadAnimation 死代码作为 bundleWaiver（不要求 bundle 字面量=0）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMinimalProbe } from "./minimal-render-probe-lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);

function walkFiles(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(p, out);
    else if (/\.(ts|tsx|js|mjs)$/i.test(entry.name)) out.push(p);
  }
}

function collectMatches(text, patterns) {
  const hits = [];
  for (const re of patterns) {
    const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
    const globalRe = new RegExp(re.source, flags);
    let m;
    while ((m = globalRe.exec(text)) !== null) {
      hits.push({ pattern: re.source, match: m[0], index: m.index });
      if (m[0].length === 0) globalRe.lastIndex += 1;
    }
  }
  return hits;
}

const EXPECTED_BUNDLE = {
  vmdWord: 1,
  vmdExt: 0,
  loadAnimation: 5,
  minMmdLoaderMarkers: 1,
  minLoadVmdMarkers: 2,
};

function evaluateBundleWaiver(bundleText) {
  const vmdWord = (bundleText.match(/\bvmd\b/gi) || []).length;
  const vmdExt = (bundleText.match(/\.vmd/gi) || []).length;
  const loadAnimation = (bundleText.match(/loadAnimation/gi) || []).length;
  const mmdLoaderMarkers = (bundleText.match(/MMDLoader/g) || []).length;
  const loadVmdMarkers = (bundleText.match(/loadVMD/g) || []).length;
  const countsMatch =
    vmdWord === EXPECTED_BUNDLE.vmdWord &&
    vmdExt === EXPECTED_BUNDLE.vmdExt &&
    loadAnimation === EXPECTED_BUNDLE.loadAnimation;
  const sourceValid =
    mmdLoaderMarkers >= EXPECTED_BUNDLE.minMmdLoaderMarkers &&
    loadVmdMarkers >= EXPECTED_BUNDLE.minLoadVmdMarkers;
  return {
    allowed: countsMatch && sourceValid,
    countsMatch,
    sourceValid,
    counts: { vmdWord, vmdExt, loadAnimation },
    markers: { mmdLoader: mmdLoaderMarkers, loadVmd: loadVmdMarkers },
    expected: EXPECTED_BUNDLE,
  };
}

function scanZeroVmd() {
  const files = [];
  walkFiles(path.join(demoRoot, "src"), files);
  const patterns = [/\bvmd\b/i, /loadAnimation/i, /\.vmd\b/i];
  const sourceHits = [];
  for (const file of files) {
    const rel = path.relative(demoRoot, file).replace(/\\/g, "/");
    const text = fs.readFileSync(file, "utf8");
    for (const hit of collectMatches(text, patterns)) {
      sourceHits.push({ file: rel, ...hit });
    }
  }
  const bundlePath = path.join(demoRoot, "dist", "bundle.js");
  let bundleBytes = 0;
  let bundleHits = [];
  let bundleText = "";
  if (fs.existsSync(bundlePath)) {
    bundleText = fs.readFileSync(bundlePath, "utf8");
    bundleBytes = fs.statSync(bundlePath).size;
    bundleHits = collectMatches(bundleText, patterns);
  }
  const vmdWord = bundleHits.filter((h) => /\bvmd\b/i.test(h.match)).length;
  const vmdExt = bundleHits.filter((h) => /\.vmd/i.test(h.match)).length;
  const loadAnimation = bundleHits.filter((h) => /loadAnimation/i.test(h.match)).length;
  const waiverEval = evaluateBundleWaiver(bundleText);
  const bundleWaiver = {
    allowed: bundleText.length > 0 && waiverEval.allowed,
    code: "three-MMDLoader-dead-vmd",
    source:
      `MMDLoader=${waiverEval.markers.mmdLoader} loadVMD=${waiverEval.markers.loadVmd} ` +
      `+ expected counts vmdWord=${EXPECTED_BUNDLE.vmdWord} vmdExt=${EXPECTED_BUNDLE.vmdExt} loadAnimation=${EXPECTED_BUNDLE.loadAnimation} ` +
      "(three r159 MMDLoader.js dead code)",
    reason:
      "official MMDLoader keeps unused VMD parser / loadAnimation / loadVmd methods; this demo only calls loader.load(PMX) and never invokes them",
    bytes: bundleBytes,
    vmdWord,
    vmdExt,
    loadAnimation,
    countsMatch: waiverEval.countsMatch,
    sourceValid: waiverEval.sourceValid,
    markers: waiverEval.markers,
    expected: waiverEval.expected,
  };
  const fakeBundleChecks = {
    anyVmdLiteral:
      evaluateBundleWaiver('function x(){ return "vmd"; } /* loadAnimation */').allowed === false,
    mmdLoaderWithoutExpectedCounts:
      evaluateBundleWaiver("const MMDLoader = 1; loadVMD; loadVMD; vmd;").allowed === false,
  };
  return {
    filesScanned: files.length,
    sourceHits,
    bundleBytes,
    bundleHits,
    bundleCheck: { vmdWord, vmdExt, loadAnimation },
    bundleWaiver,
    fakeBundleChecks,
  };
}

const staticScan = scanZeroVmd();

await runMinimalProbe(
  "ik-zero-vmd-probe",
  async (cdp, requested = []) => {
    const checks = [];
    const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
    check(
      "零 VMD 源码硬门禁（无排除名单）：src/** 无 vmd / loadAnimation / .vmd",
      staticScan.sourceHits.length === 0,
      { filesScanned: staticScan.filesScanned, hits: staticScan.sourceHits.slice(0, 20), total: staticScan.sourceHits.length },
    );
    check(
      "零 VMD bundle 字面量 waiver 收紧（要求官方 MMDLoader 标记 + 期望计数，任意 vmd 字面量不放行）",
      staticScan.bundleBytes > 0 &&
        staticScan.bundleWaiver.allowed === true &&
        staticScan.bundleWaiver.countsMatch === true &&
        staticScan.bundleWaiver.sourceValid === true &&
        staticScan.bundleWaiver.markers.mmdLoader >= EXPECTED_BUNDLE.minMmdLoaderMarkers &&
        staticScan.bundleWaiver.markers.loadVmd >= EXPECTED_BUNDLE.minLoadVmdMarkers &&
        staticScan.bundleWaiver.loadAnimation === EXPECTED_BUNDLE.loadAnimation &&
        staticScan.bundleWaiver.vmdWord === EXPECTED_BUNDLE.vmdWord &&
        staticScan.bundleWaiver.vmdExt === EXPECTED_BUNDLE.vmdExt,
      { bytes: staticScan.bundleBytes, bundleCheck: staticScan.bundleCheck, bundleWaiver: staticScan.bundleWaiver, totalHits: staticScan.bundleHits.length, hits: staticScan.bundleHits.slice(0, 10) },
    );
    check(
      "零 VMD waiver 判据自检：fake bundle（仅 vmd 字面量 / 缺期望计数）→ allowed=false",
      staticScan.fakeBundleChecks.anyVmdLiteral === true &&
        staticScan.fakeBundleChecks.mmdLoaderWithoutExpectedCounts === true,
      staticScan.fakeBundleChecks,
    );

    const raw = await cdp.evalJson(
      `JSON.stringify((() => {
        const d = window.__demo;
        const m = d.meta() || {};
        const mi = d.mmdInfo() || {};
        const ik = d.ikState() || {};
        return {
          mmd: m.mmd || null,
          metaIk: m.ik ? { driver: m.ik.driver, mode: m.ik.mode, h: m.ik.h, spring: m.ik.spring, blinkAvailable: m.ik.blinkAvailable } : null,
          mmdInfo: { loaded: mi.loaded, driver: mi.driver, clips: mi.clips, vmdRequests: mi.vmdRequests, anim: mi.anim },
          ikState: { driver: ik.driver, mode: ik.mode, p: ik.p, legs: ik.legs },
          shaderErrors: window.__SHADER_ERRORS__ === undefined ? null : window.__SHADER_ERRORS__,
        };
      })())`,
    );
    const info = JSON.parse(raw);
    const vmdRequests = requested.filter((u) => /\.vmd(\?|$)/i.test(u));
    check("CDP 运行期 vmdRequests=0", vmdRequests.length === 0, { vmdRequests, requestCount: requested.length });
    check(
      "meta().ik.driver=ik + spring 状态自洽（enabled ⇔ missingCount===0；missing 列表长度一致）+ blink 缺口登记",
      info.metaIk &&
        info.metaIk.driver === "ik" &&
        info.metaIk.spring &&
        typeof info.metaIk.spring.enabled === "boolean" &&
        info.metaIk.spring.enabled === (info.metaIk.spring.missingCount === 0) &&
        Array.isArray(info.metaIk.spring.springMissingBones) &&
        info.metaIk.spring.springMissingBones.length === info.metaIk.spring.missingCount &&
        (info.metaIk.spring.matchedCount ?? 0) + info.metaIk.spring.missingCount > 0 &&
        info.metaIk.blinkAvailable === false,
      info.metaIk,
    );
    check(
      "mmdInfo() 新契约：driver=ik / clips=[] / vmdRequests=0 / anim 合法",
      info.mmdInfo.loaded === true &&
        info.mmdInfo.driver === "ik" &&
        Array.isArray(info.mmdInfo.clips) &&
        info.mmdInfo.clips.length === 0 &&
        info.mmdInfo.vmdRequests === 0 &&
        // branch-justification: 探针契约断言 anim 字段类型为 string，属于契约检查非业务分支
        typeof info.mmdInfo.anim === "string",
      info.mmdInfo,
    );
    check(
      "ikState() 有程序化 IK 腿残差且两腿存在",
      // branch-justification: 探针契约断言 driver 固定为程序化 ik 驱动，属于契约检查非业务分支
      info.ikState.driver === "ik" &&
        Array.isArray(info.ikState.legs) &&
        info.ikState.legs.length === 2 &&
        info.ikState.legs.every((l) => Number.isFinite(l.residual)),
      info.ikState,
    );
    check(
      "meta().mmd = {driver:ik, clipCount:0}",
      info.mmd && info.mmd.driver === "ik" && info.mmd.clipCount === 0 && info.mmd.loaded === true,
      info.mmd,
    );
    check("__SHADER_ERRORS__ 为空/未定义", info.shaderErrors === null || info.shaderErrors === undefined, { shaderErrors: info.shaderErrors });
    return { checks, staticScan, info };
  },
  { query: "?shot=1" },
);
