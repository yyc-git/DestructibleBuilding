#!/usr/bin/env node
// P2 全技能探针：PC(?shot=1) 覆盖 §3 1-16 + 轮盘/关卡，touch(?shot=1&touch=1) 覆盖 §3-17。
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runMinimalProbe } from "./minimal-render-probe-lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.dirname(here);
const outDir = path.join(demoRoot, "out");

function decodePng(buf) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(sig)) throw new Error("not a PNG");
  let pos = 8, width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    // branch-justification: PNG chunk type 是 PNG 规范固定字面量（IHDR/IDAT/IEND），非业务枚举
    if (type === "IHDR") { width = data.readUInt32BE(0); height = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; interlace = data[12]; }
    // branch-justification: PNG 规范固定 chunk 字面量 IDAT（像素数据块）
    else if (type === "IDAT") idat.push(data);
    // branch-justification: PNG 规范固定 chunk 字面量 IEND（文件结束块）
    else if (type === "IEND") break;
  }
  if (bitDepth !== 8 || interlace !== 0) throw new Error(`unsupported PNG bitDepth=${bitDepth} interlace=${interlace}`);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0;
  if (!channels) throw new Error(`unsupported PNG colorType=${colorType}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  let rp = 0;
  for (let y = 0; y < height; y += 1) {
    const ft = raw[rp++], row = y * stride, prev = row - stride;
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
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; val = rawByte + pr; }
      else throw new Error(`bad PNG filter ${ft}`);
      out[row + x] = val & 0xff;
    }
  }
  return { width, height, channels, stride, data: out };
}
function rgbAt(img, x, y) {
  const o = y * img.stride + x * img.channels;
  if (img.channels <= 2) return [img.data[o], img.data[o], img.data[o]];
  return [img.data[o], img.data[o + 1], img.data[o + 2]];
}
function pixelStats(img) {
  let minL = 255, maxL = 0, sumL = 0, n = 0;
  const distinct = new Set();
  const step = Math.max(1, Math.floor((img.width * img.height) / 6000));
  for (let i = 0; i < img.width * img.height; i += step) {
    const x = i % img.width, y = Math.floor(i / img.width);
    const [r, g, b] = rgbAt(img, x, y);
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (l < minL) minL = l; if (l > maxL) maxL = l; sumL += l; n += 1;
    distinct.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
  }
  return { minL: Math.round(minL), maxL: Math.round(maxL), meanL: Math.round((sumL / n) * 10) / 10, distinct: distinct.size };
}
function diffStats(a, b) {
  if (a.width !== b.width || a.height !== b.height) throw new Error("dimension mismatch");
  let changed = 0, total = 0, sumAbs = 0;
  const step = Math.max(1, Math.floor((a.width * a.height) / 40000));
  for (let i = 0; i < a.width * a.height; i += step) {
    const x = i % a.width, y = Math.floor(i / a.width);
    const [r1, g1, b1] = rgbAt(a, x, y), [r2, g2, b2] = rgbAt(b, x, y);
    const d = Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);
    if (d > 24) changed += 1; sumAbs += d; total += 1;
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
const shotMeta = (s) => ({ file: path.basename(s.file), bytes: s.bytes, width: s.width, height: s.height, stats: s.stats });
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const near = (a, b, tol) => finite(a) && Math.abs(a - b) <= tol;

const P2_LIB = `
(() => {
  const d = window.__demo;
  const key = (type, code, repeat) => window.dispatchEvent(new KeyboardEvent(type, { code, repeat: !!repeat, bubbles: true, cancelable: true }));
  const hitLog = () => d.hitLog() || [];
  const state = () => d.ikState() || {};
  const meta = () => d.meta() || {};
  const info = () => d.damageInfo() || {};
  const particle = () => { const m = meta(); return m.particles || {}; };
  const start = () => { d.reset(); const m = d.setIkMode(true); d.advance(0.05); return { mode: m, state: state(), aim: d.aimInfo(), touch: d.touchInfo() }; };
  const until = (kind, hit0, maxMs, dt) => {
    const step = dt || 0.05; const n = Math.max(1, Math.ceil((maxMs || 2500) / step));
    for (let i = 0; i < n; i += 1) { d.advance(step); const f = hitLog().slice(hit0).find((h) => h.kind === kind); if (f) return f; }
    return null;
  };
  window.__p2 = { d, key, hitLog, state, meta, info, particle, start, until };
  return true;
})()
`;

async function pcScenario(cdp) {
  const checks = [];
  const shots = {};
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  const p2 = async (body) =>
    JSON.parse(await cdp.evalJson("JSON.stringify((() => { " + body + " })())"));
  await cdp.evalJson(P2_LIB);

  const init = await p2(`
    const p = window.__p2; const d = p.d;
    const start = p.start();
    const ti = d.touchInfo() || {};
    const pad = !!document.getElementById("touchPad");
    const htmlTouch = document.documentElement.classList.contains("touch");
    const ids = ["ik-step","ik-special-0","ik-special-1","ik-special-2","ik-special-3","ik-special-4","walk-hold-go","walk-hold-stop","stance-crawl","stance-stand","expr-neutral","expr-smile","expr-blush"];
    const wheel = document.getElementById("wheel");
    const m = d.meta() || {};
    return {
      start, touch: ti, pad, htmlTouch,
      canvasTotal: document.querySelectorAll("canvas").length,
      buttons: ids.map((id) => ({ id, exists: !!document.getElementById(id) })),
      wheelExists: !!wheel,
      wheelSpans: wheel ? wheel.querySelectorAll("span").length : 0,
      spring: m.ik && m.ik.spring,
      blinkAvailable: m.ik && m.ik.blinkAvailable,
      userParam: new URLSearchParams(location.search).get("user"),
    };
  `);
  check(
    "P2 ?user=probe-p2 不破坏地图/IK 主链路（URL 参数保留且 ready）",
    init.userParam === "probe-p2" && init.start && init.start.state && init.start.state.driver === "ik",
    { userParam: init.userParam },
  );
  check(
    "P2 §3-17 PC 互斥：?shot=1 无 #touchPad、无 .touch、单 canvas",
    init.pad === false && init.htmlTouch === false &&
      init.touch && init.touch.mounted === false && init.touch.supported === false &&
      init.canvasTotal === 1,
    { pad: init.pad, htmlTouch: init.htmlTouch, touch: init.touch, canvasTotal: init.canvasTotal },
  );
  check(
    "P2 面板按钮齐全 + #wheel 5 项",
    init.buttons.every((b) => b.exists) && init.wheelExists === true && init.wheelSpans === 5,
    init.buttons,
  );

  // 1 stomp
  const stomp = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const h = p.state().h;
    const hit0 = p.hitLog().length; const imp0 = p.info().impactCount || 0;
    const started = d.skill("stomp");
    const hit = p.until("stomp", hit0, 2500, 0.05);
    return {
      h, started, hit,
      hitCount: p.hitLog().length - hit0,
      impactDelta: (p.info().impactCount || 0) - imp0,
      particles: p.particle(),
      driver: (p.meta().ik || {}).driver,
    };
  `);
  shots.stomp = await capturePng(cdp, "ik-p2-stomp.png");
  check(
    "§3-1 stomp：power≈0.83 / d=h*(0.102+0.273*0.83) / hit+impact+particles / driver=ik",
    stomp.started && stomp.started.started === true &&
      stomp.hit && stomp.hit.kind === "stomp" &&
      near(stomp.hit.power, 0.83, 1e-6) &&
      near(stomp.hit.d, stomp.h * (0.102 + 0.273 * 0.83), 1e-4) &&
      stomp.hitCount === 1 && stomp.impactDelta >= 1 &&
      (stomp.particles.instances || 0) > 0 && stomp.driver === "ik",
    stomp,
  );

  // 2 charge + aim
  const charge0 = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    return { aim0: d.aimInfo(), hit0: p.hitLog().length, imp0: p.info().impactCount || 0 };
  `);
  shots.aimOff = await capturePng(cdp, "ik-p2-aim-off.png");
  const charge1 = await p2(`
    const p = window.__p2, d = p.d;
    const started = d.skill("charge");
    d.advance(0.5);
    const s = p.state();
    return {
      started,
      held: !!(s.action && s.action.held),
      power: s.action ? s.action.power : null,
      aim1: d.aimInfo(),
      aimVisible: (p.meta().ik || {}).aim ? (p.meta().ik.aim.visible === true) : null,
    };
  `);
  shots.charge = await capturePng(cdp, "ik-p2-charge.png");
  const charge2 = await p2(`
    const p = window.__p2, d = p.d;
    const s0 = p.state(); const powerBefore = s0.action ? s0.action.power : null;
    const hit0 = p.hitLog().length; const imp0 = p.info().impactCount || 0;
    const rel = d.releaseSkill();
    const hit = p.until("charge", hit0, 3000, 0.05);
    d.advance(0.3);
    const s1 = p.state(); const aimAfter = d.aimInfo();
    return {
      released: !!(rel && rel.released),
      powerBefore, hit,
      hitCount: p.hitLog().length - hit0,
      impactDelta: (p.info().impactCount || 0) - imp0,
      particles: p.particle(),
      actionAfter: s1.action,
      aimAfter,
      driver: (p.meta().ik || {}).driver,
    };
  `);
  check(
    "§3-2 charge：按住 held+power>0；release 后 hit power 对齐；hit/impact/particles",
    charge1.started && charge1.started.started === true &&
      charge1.held === true && finite(charge1.power) && charge1.power > 0 &&
      charge2.released === true &&
      charge2.hit && charge2.hit.kind === "charge" &&
      near(charge2.hit.power, charge2.powerBefore, 1e-5) &&
      charge2.hitCount === 1 && charge2.impactDelta >= 1 &&
      (charge2.particles.instances || 0) > 0 && charge2.driver === "ik",
    { charge1, charge2 },
  );
  check(
    "§3-16 aim HUD：无 action 不可见 → charge 未落地 visible+power 对齐 → 落地后不可见",
    charge0.aim0 === null &&
      charge1.aim1 && charge1.aim1.visible === true &&
      near(charge1.aim1.power, charge1.power, 1e-6) &&
      charge1.aimVisible === true &&
      charge2.aimAfter === null,
    { aim0: charge0.aim0, aim1: charge1.aim1, aimVisibleMeta: charge1.aimVisible, aimAfter: charge2.aimAfter },
  );

  // 3 jump
  const jump = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const s0 = p.state(); const h = s0.h; const p0 = s0.p;
    const hit0 = p.hitLog().length; const imp0 = p.info().impactCount || 0;
    const started = d.skill("jump");
    const hit = p.until("jump", hit0, 3000, 0.05);
    const s1 = p.state(); const p1 = s1.p;
    return {
      h, p0, p1, moved: Math.hypot(p1[0] - p0[0], p1[2] - p0[2]),
      started, hit,
      hitCount: p.hitLog().length - hit0,
      impactDelta: (p.info().impactCount || 0) - imp0,
      particles: p.particle(),
      driver: (p.meta().ik || {}).driver,
    };
  `);
  shots.jump = await capturePng(cdp, "ik-p2-jump.png");
  check(
    "§3-3 jump：power=1 / 前移≈0.31h / hit+impact+particles",
    jump.started && jump.started.started === true &&
      jump.hit && jump.hit.kind === "jump" && near(jump.hit.power, 1, 1e-6) &&
      jump.moved > jump.h * 0.25 && jump.moved < jump.h * 0.4 &&
      jump.hitCount === 1 && jump.impactDelta >= 1 &&
      (jump.particles.instances || 0) > 0 && jump.driver === "ik",
    jump,
  );

  // 4 special0
  const sp0 = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const h = p.state().h;
    const hit0 = p.hitLog().length; const imp0 = p.info().impactCount || 0;
    const started = d.special(0);
    const hit = p.until("stomp", hit0, 2500, 0.05);
    return { h, started, hit, impactDelta: (p.info().impactCount || 0) - imp0, particles: p.particle() };
  `);
  check(
    "§3-4 special0 重踏：action.special=0 / stomp power=1 / d=h*(0.102+0.273) / impact",
    sp0.started && sp0.started.started === true &&
      sp0.started.action && sp0.started.action.special === 0 &&
      sp0.hit && sp0.hit.kind === "stomp" && near(sp0.hit.power, 1, 1e-6) &&
      near(sp0.hit.d, sp0.h * (0.102 + 0.273), 1e-4) &&
      sp0.impactDelta >= 1 && (sp0.particles.instances || 0) > 0,
    sp0,
  );

  // 5 special1
  const sp1Start = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const h = p.state().h;
    const hit0 = p.hitLog().length; const imp0 = p.info().impactCount || 0;
    const started = d.special(1);
    const landHit = p.until("stomp", hit0, 2500, 0.05);
    return { h, imp0, started, landHit, action: p.state().action };
  `);
  let peakObserved = 0;
  for (let i = 0; i < 50; i += 1) {
    const cur = await p2(`
      const p = window.__p2, d = p.d;
      d.advance(0.03);
      const s = p.state();
      return { twist: s.twist, hasAction: !!s.action };
    `);
    peakObserved = Math.max(peakObserved, Math.abs(cur.twist || 0));
    if (Math.abs(cur.twist || 0) >= 0.7 || !cur.hasAction) break;
  }
  shots.special1 = await capturePng(cdp, "ik-p2-special1.png");
  const sp1 = await p2(`
    const p = window.__p2, d = p.d;
    let maxTwist = Math.abs(p.state().twist || 0);
    for (let i = 0; i < 120; i += 1) {
      const s = p.state();
      const t = Math.abs(s.twist || 0);
      if (t > maxTwist) maxTwist = t;
      if (!s.action) break;
      d.advance(0.025);
    }
    const hitsAll = p.hitLog().map((h) => ({ kind: h.kind, power: h.power, d: h.d, t: h.t }));
    const nBefore = p.hitLog().length;
    d.advance(0.3);
    return {
      maxTwist, hitsAll,
      grind: hitsAll.filter((h) => h.kind === "grind"),
      stomp: hitsAll.filter((h) => h.kind === "stomp"),
      extraDelta: p.hitLog().length - nBefore,
      actionAfter: p.state().action,
      impact: p.info().impactCount || 0,
      particles: p.particle(),
    };
  `);
  {
    const h = sp1Start.h;
    const rMin = h * 0.25;
    const rMax = h * (0.25 + 0.085 * 1.15);
    const radiiOk = sp1.grind.length >= 1 && sp1.grind.every((x) => x.d >= rMin - 1e-4 && x.d <= rMax + 1e-4);
    const maxTwist = Math.max(peakObserved, sp1.maxTwist || 0);
    check(
      "§3-5 special1 旋碾：stomp+grind 命中 / radius∈[0.25h,0.25h+0.085h*1.15] / twist≈0.83 / 窗口后无新增",
      sp1Start.started && sp1Start.started.started === true &&
        sp1Start.landHit && sp1Start.landHit.kind === "stomp" &&
        sp1.stomp.length === 1 && sp1.grind.length === 8 && radiiOk &&
        maxTwist >= 0.7 && maxTwist <= 0.85 &&
        sp1.extraDelta === 0 && sp1.actionAfter === null &&
        sp1.impact - sp1Start.imp0 >= 1,
      { start: sp1Start, sp1, maxTwist, rMin, rMax, radiiOk },
    );
  }

  // 6 special2
  const sp2 = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const hit0 = p.hitLog().length; const imp0 = p.info().impactCount || 0;
    const started = d.special(2);
    for (let i = 0; i < 160; i += 1) {
      d.advance(0.025);
      if (p.hitLog().filter((h) => h.kind === "stomp").length >= 3) break;
    }
    d.advance(0.4);
    const hits = p.hitLog().filter((h) => h.kind === "stomp").map((h) => ({ power: h.power, d: h.d }));
    return {
      started, hits,
      hitCount: p.hitLog().length - hit0,
      impactDelta: (p.info().impactCount || 0) - imp0,
      actionAfter: p.state().action,
      particles: p.particle(),
    };
  `);
  {
    const powers = sp2.hits.map((x) => x.power);
    const expect = [0.45, 0.665, 0.88];
    check(
      "§3-6 special2 三连踏：3 次 stomp power=0.45/0.665/0.88 / impact +3",
      sp2.started && sp2.started.started === true &&
        sp2.started.action && sp2.started.action.special === 2 &&
        powers.length === 3 && expect.every((v, i) => near(powers[i], v, 1e-6)) &&
        sp2.impactDelta >= 3 &&
        (sp2.actionAfter === null || sp2.actionAfter.repeat === 0),
      { sp2, powers, expect },
    );
  }

  // 7 special3
  const sp3 = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const hit0 = p.hitLog().length; const imp0 = p.info().impactCount || 0;
    const started = d.special(3);
    d.advance(1.0);
    const mid = p.state();
    const hit = p.until("stomp", hit0, 2000, 0.05);
    return { started, midAction: mid.action, hit, impactDelta: (p.info().impactCount || 0) - imp0, particles: p.particle() };
  `);
  check(
    "§3-7 special3 高抬腿：1.0s 时仍未落地 / stomp power=1 / impact",
    sp3.started && sp3.started.started === true &&
      sp3.started.action && sp3.started.action.special === 3 &&
      sp3.midAction && sp3.midAction.special === 3 && sp3.midAction.landed === false &&
      sp3.hit && sp3.hit.kind === "stomp" && near(sp3.hit.power, 1, 1e-6) &&
      sp3.impactDelta >= 1 && (sp3.particles.instances || 0) > 0,
    sp3,
  );

  // 8 special4
  const sp4 = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const s0 = p.state(); const h = s0.h; const p0 = s0.p;
    const hit0 = p.hitLog().length; const imp0 = p.info().impactCount || 0;
    const started = d.special(4);
    const hit = p.until("jump", hit0, 3000, 0.05);
    const p1 = p.state().p;
    return {
      h, p0, p1, moved: Math.hypot(p1[0] - p0[0], p1[2] - p0[2]),
      started, hit,
      impactDelta: (p.info().impactCount || 0) - imp0,
      particles: p.particle(),
    };
  `);
  check(
    "§3-8 special4 跳踩：action.special=4 / jump power=1 / 前移≈0.31h / impact",
    sp4.started && sp4.started.started === true &&
      sp4.started.action && sp4.started.action.special === 4 &&
      sp4.hit && sp4.hit.kind === "jump" && near(sp4.hit.power, 1, 1e-6) &&
      sp4.moved > sp4.h * 0.25 && sp4.moved < sp4.h * 0.4 &&
      sp4.impactDelta >= 1 && (sp4.particles.instances || 0) > 0,
    sp4,
  );

  // 9 walk
  const walk = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const imp0 = p.info().impactCount || 0;
    const pi0 = d.particleInfo() || {};
    const steps0 = pi0.stepCounter || 0;
    const r = d.walk({ direction: { x: 0, z: -1 }, steps: 2 });
    for (let i = 0; i < 240; i += 1) {
      d.advance(0.1);
      const hits = p.hitLog().filter((h) => h.kind === "walk");
      const s = p.state();
      if (hits.length >= 2 && s.walk === false && (s.session === null || s.session.released === true)) break;
    }
    const hits = p.hitLog().filter((h) => h.kind === "walk").map((h) => ({ power: h.power, foot: h.foot }));
    const s = p.state();
    const pi1 = d.particleInfo() || {};
    return {
      r, hits, hitCount: hits.length,
      impactDelta: (p.info().impactCount || 0) - imp0,
      stepDelta: (pi1.stepCounter || 0) - steps0,
      walk: s.walk, session: s.session, settled: s.settled, particles: p.particle(),
    };
  `);
  check(
    "§3-9 walk（步数模式）：恰好 2 条 walk hit power=0.015 / 走完 walk=false / 粒子+impact",
    walk.r && walk.hitCount === 2 &&
      walk.hits.every((h) => near(h.power, 0.015, 1e-9)) &&
      walk.walk === false &&
      (walk.session === null || walk.session.released === true) &&
      walk.impactDelta === 2 && walk.stepDelta === 2 &&
      (walk.particles.instances || 0) > 0,
    walk,
  );

  // 10 walk-hold
  const wh = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const r = d.walkHold({ direction: { x: 0, z: -1 } });
    d.advance(2.0);
    const midHits = p.hitLog().filter((h) => h.kind === "walk").length;
    const stop = d.walkStop();
    const n0 = p.hitLog().length;
    d.advance(2.0);
    const s = p.state();
    return {
      r, midHits, stop,
      extraDelta: p.hitLog().length - n0,
      settled: s.settled, walk: s.walk, session: s.session,
    };
  `);
  check(
    "§3-10 walk-hold：2s 持续出 walk hit / walkStop 后无新增且 settled=true",
    wh.r && wh.r.hold === true && wh.midHits > 0 &&
      wh.stop && wh.stop.stopped === true &&
      wh.extraDelta === 0 && wh.settled === true && wh.walk === false,
    wh,
  );

  // 11 stance
  const crawl0 = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    d.advance(0.5);
    const settled0 = p.state().settled;
    const crawlOk = d.setStance("crawl");
    d.advance(2.2);
    const s = p.state();
    return { settled0, crawlOk, stanceId: s.stanceId, stancePhase: s.stancePhase, stanceT: s.stanceT, hit0: p.hitLog().length };
  `);
  shots.crawl = await capturePng(cdp, "ik-p2-crawl.png");
  const crawl1 = await p2(`
    const p = window.__p2, d = p.d;
    const hit0 = p.hitLog().length;
    const skillRes = d.skill("stomp");
    d.advance(1.5);
    const hitsAfter = p.hitLog().length;
    const standOk = d.setStance("stand");
    d.advance(2.2);
    const s = p.state();
    return { skillRes, hitsAfter, standOk, stanceId: s.stanceId, stancePhase: s.stancePhase };
  `);
  check(
    "§3-11 stance/crawl：crawl 稳定 / crawl 下 stomp 被拒无 hit / stand 恢复稳定",
    crawl0.crawlOk === true && crawl0.stanceId === "crawl" && crawl0.stancePhase === "stable" &&
      crawl1.skillRes === null && crawl1.hitsAfter === crawl0.hit0 &&
      crawl1.standOk === true && crawl1.stanceId === "stand" && crawl1.stancePhase === "stable",
    { crawl0, crawl1 },
  );

  // 12 expression
  const expr0 = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const okSmile = d.setExpression("smile", 1, 0);
    d.advance(0.2);
    const s = p.state();
    return { okSmile, baseName: s.expression.baseName, target: s.expression.target, base: s.expression.base };
  `);
  shots.expression = await capturePng(cdp, "ik-p2-expression.png");
  const expr1 = await p2(`
    const p = window.__p2, d = p.d;
    const okBlush = d.setExpression("blush", 1, 0);
    d.advance(0.2);
    const sBlush = p.state();
    const okNeutral = d.setExpression("neutral", 1, 0);
    d.advance(0.2);
    const sNeutral = p.state();
    d.setExpression("smile", 1, 0);
    d.advance(0.1);
    const hit0 = p.hitLog().length;
    const sk = d.skill("stomp");
    const hit = p.until("stomp", hit0, 2500, 0.05);
    d.advance(0.2);
    const sAfter = p.state();
    const m = p.meta();
    return {
      okBlush, blushTarget: sBlush.expression.target,
      okNeutral, neutralTarget: sNeutral.expression.target, neutralBaseName: sNeutral.expression.baseName,
      stompHit: !!hit, stompKey: !!sk,
      afterTarget: sAfter.expression.target, afterBaseName: sAfter.expression.baseName,
      afterActionExprActive: !!(sAfter.expression.action && sAfter.expression.action.active),
      blinkAvailable: m.ik ? m.ik.blinkAvailable : null,
    };
  `);
  check(
    "§3-12 expression：smile/blush/neutral 权重正确 / stomp 不改 笑い / blinkAvailable=false",
    expr0.okSmile === true && expr0.baseName === "smile" &&
      expr0.target[1] >= 0.999 && expr0.base[1] >= 0.999 && expr0.target[2] <= 0.001 &&
      expr1.okBlush === true && expr1.blushTarget[1] <= 0.001 && expr1.blushTarget[2] >= 0.999 &&
      expr1.okNeutral === true && expr1.neutralBaseName === "neutral" &&
      expr1.neutralTarget.every((v) => v <= 0.001) &&
      expr1.stompKey === true && expr1.stompHit === true &&
      expr1.afterBaseName === "smile" &&
      expr1.afterTarget[1] >= 0.999 && expr1.afterTarget[2] <= 0.001 &&
      expr1.afterActionExprActive === false && expr1.blinkAvailable === false,
    { expr0, expr1 },
  );

  // 13 G mode
  const gmode = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const t1 = d.toggleStep();
    d.advance(0.1);
    const s1 = p.state(); const cam1 = d.hugeDebug().camera.fov;
    const t2 = d.toggleStep();
    d.advance(0.1);
    const s2 = p.state(); const cam2 = d.hugeDebug().camera.fov;
    return { t1, t2, step1: s1.step, step2: s2.step, cam1, cam2, metaStep1: p.meta().ik ? p.meta().ik.step : null };
  `);
  check(
    "§3-13 G 模式：toggleStep 翻转 step 且 FOV 68 ↔ 59",
    gmode.t1 && gmode.t1.toggled === true && gmode.step1 === true && near(gmode.cam1, 68, 1e-6) &&
      gmode.t2 && gmode.t2.toggled === true && gmode.step2 === false && near(gmode.cam2, 59, 1e-6),
    gmode,
  );

  // 14 drag
  const drag0 = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    d.toggleStep();
    d.advance(0.1);
    return { aim: d.aimInfo(), step: p.state().step, hits: p.hitLog().length };
  `);
  shots.stepAimOff = await capturePng(cdp, "ik-p2-step-aim-off.png");
  const drag1 = await p2(`
    const p = window.__p2, d = p.d;
    const s0 = p.state();
    const h = s0.h; const last = s0.last;
    const foot0 = s0.feet[last].slice();
    const hit0 = p.hitLog().length;
    p.key("keydown", "ShiftLeft");
    d.advance(0.05);
    const canvas = document.getElementById("view");
    const mv = (x, mx) => {
      const ev = new MouseEvent("mousemove", { clientX: x, clientY: 400, bubbles: true, cancelable: true });
      Object.defineProperty(ev, "movementX", { value: mx });
      Object.defineProperty(ev, "movementY", { value: 0 });
      canvas.dispatchEvent(ev);
    };
    mv(100, 60);
    mv(160, 60);
    d.advance(0.05);
    const s = p.state(); const aim = d.aimInfo();
    return {
      h, last, foot0, foot: s.feet[last].slice(),
      moved: Math.hypot(s.feet[last][0] - foot0[0], s.feet[last][2] - foot0[2]),
      twist: s.twist, tilt: s.tilt, aim, action: s.action,
      hitsDelta: p.hitLog().length - hit0, step: s.step,
    };
  `);
  shots.stepAim = await capturePng(cdp, "ik-p2-step-aim.png");
  const drag2 = await p2(`
    const p = window.__p2, d = p.d;
    p.key("keyup", "ShiftLeft");
    d.toggleStep();
    d.advance(0.1);
    const s = p.state();
    return {
      step: s.step, aim: d.aimInfo(), tilt: s.tilt, twist: s.twist,
      footY: s.feet[s.last][1], action: s.action, hits: p.hitLog().length,
    };
  `);
  {
    const limit = drag1.h * 0.089 + 1e-3;
    check(
      "§3-14 drag（G+Shift+鼠标）：足位移在锚点≤0.089h / |twist|≤0.82 / aim visible+foot=last / 无 hit",
      drag0.aim === null &&
        drag1.step === true && drag1.moved > 0.05 && drag1.moved <= limit &&
        Math.abs(drag1.twist) <= 0.82 + 1e-6 &&
        drag1.aim && drag1.aim.visible === true && drag1.aim.foot === drag1.last &&
        drag1.action === null && drag1.hitsDelta === 0 &&
        drag2.step === false && drag2.aim === null &&
        Math.abs(drag2.tilt) < 1e-6 && Math.abs(drag2.twist) < 1e-6 &&
        Math.abs(drag2.footY) < 1e-4,
      { drag0, drag1, drag2, limit },
    );
  }

  // 15 grind
  const grind0 = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    d.toggleStep();
    d.advance(0.1);
    const hit0 = p.hitLog().length; const imp0 = p.info().impactCount || 0;
    p.key("keydown", "ControlLeft");
    d.advance(0.6);
    const s = p.state();
    const hits = p.hitLog().slice(hit0).filter((h) => h.kind === "grind").map((h) => ({ power: h.power, d: h.d, t: h.t }));
    return {
      h: s.h, step: s.step, hits, hitCount: hits.length,
      tilt: s.tilt, twist: s.twist,
      footY: s.feet[s.last][1],
      action: s.action,
      impactDelta: (p.info().impactCount || 0) - imp0,
      particles: p.particle(),
    };
  `);
  shots.grind = await capturePng(cdp, "ik-p2-grind.png");
  const grind1 = await p2(`
    const p = window.__p2, d = p.d;
    p.key("keyup", "ControlLeft");
    const n0 = p.hitLog().length;
    d.advance(0.2);
    const s = p.state();
    return {
      tilt: s.tilt, twist: s.twist, footY: s.feet[s.last][1],
      extraDelta: p.hitLog().length - n0,
      aim: d.aimInfo(),
    };
  `);
  {
    const radiiOk = grind0.hits.length >= 3 && grind0.hits.every((x) => near(x.d / grind0.h, 0.153, 1e-6));
    check(
      "§3-15 grind（G+Ctrl）：≥3 条 grind / radius/h≈0.153 / tilt≈0.42 / foot.y/h≈0.023 / 松开归零",
      grind0.step === true && grind0.hitCount >= 3 && radiiOk &&
        near(grind0.tilt, 0.42, 1e-6) &&
        near(grind0.footY / grind0.h, 0.023, 1e-6) &&
        grind0.action === null && grind0.impactDelta >= 1 &&
        grind1.extraDelta === 0 &&
        Math.abs(grind1.tilt) < 1e-6 && Math.abs(grind1.twist) < 1e-6 &&
        Math.abs(grind1.footY) < 1e-4 &&
        grind1.aim === null,
      { grind0, grind1, radiiOk },
    );
  }

  // wheel DOM
  const wheel = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const canvas = document.getElementById("view");
    const wheelEl = document.getElementById("wheel");
    const hidden0 = wheelEl.hidden;
    canvas.dispatchEvent(new MouseEvent("mousedown", { button: 1, buttons: 4, clientX: 100, clientY: 400, bubbles: true, cancelable: true }));
    const hiddenOpen = wheelEl.hidden;
    const mv = new MouseEvent("mousemove", { clientX: 180, clientY: 400, bubbles: true, cancelable: true });
    Object.defineProperty(mv, "movementX", { value: 80 });
    Object.defineProperty(mv, "movementY", { value: 0 });
    canvas.dispatchEvent(mv);
    const spans = Array.from(wheelEl.querySelectorAll("span"));
    const selected = spans.findIndex((s) => s.classList.contains("selected"));
    window.dispatchEvent(new MouseEvent("mouseup", { button: 1, bubbles: true, cancelable: true }));
    const s = d.ikState();
    const action = s ? s.action : null;
    d.advance(0.1);
    if (document.pointerLockElement) document.exitPointerLock();
    return {
      hidden0, hiddenOpen, hiddenAfter: wheelEl.hidden,
      selected, selectedText: selected >= 0 && spans[selected] ? spans[selected].textContent : null,
      special: action ? action.special : null,
      started: !!action,
    };
  `);
  check(
    "P2 轮盘 DOM：中键打开 #wheel / 拖动选择 / 松开触发对应 special",
    wheel.hidden0 === true && wheel.hiddenOpen === false &&
      wheel.selected === 1 && wheel.selectedText === "旋碾" && wheel.started === true &&
      wheel.special === wheel.selected && wheel.hiddenAfter === true,
    wheel,
  );

  // level switch (async)
  const p2a = async (body) =>
    JSON.parse(await cdp.evalJson("(async () => JSON.stringify(await (async () => { " + body + " })()))()"));
  const level = await p2a(`
    const p = window.__p2, d = p.d;
    p.start();
    const s3 = p.state();
    const base3 = { h: s3.h, boundary: s3.worldBoundary, speed: s3.walkSpeedFactor, level: d.meta().level, mode: s3.mode };
    const r4 = d.setLevel(4);
    if (r4 && r4.switched) await d.stepTransition();
    d.advance(0.1);
    const cam4 = d.hugeDebug().camera;
    const s4 = p.state();
    const m4 = d.meta();
    const step0 = (d.mmdInfo() || {}).stepCount || 0;
    const sk4 = d.skill("stomp");
    let landed = null;
    for (let i = 0; i < 60; i += 1) {
      d.advance(0.05);
      const sa = p.state().action;
      if (sa && sa.landed) { landed = { type: sa.type, power: sa.power, special: sa.special ?? null }; break; }
    }
    const stepDelta = ((d.mmdInfo() || {}).stepCount || 0) - step0;
    const l4 = {
      h: s4.h, boundary: s4.worldBoundary, speed: s4.walkSpeedFactor,
      level: m4.level, mode: s4.mode,
      landed, stepDelta,
      particles: p.particle(),
    };
    d.focus(20000, 0);
    const s4f = p.state();
    const focusP = s4f.p;
    const r3 = d.setLevel(3);
    if (r3 && r3.switched) await d.stepTransition();
    d.advance(0.1);
    const cam3 = d.hugeDebug().camera;
    const s3b = p.state();
    const m3 = d.meta();
    const l3b = { h: s3b.h, boundary: s3b.worldBoundary, speed: s3b.walkSpeedFactor, level: m3.level, mode: s3b.mode };
    return { base3, set4: r4, l4, focusP, set3: r3, l3b, sk4Started: !!sk4, cam4, cam3 };
  `);
  {
    check(
      "P2 关卡切换 h=200↔1200：IK state 重建 / boundary+speed / L4 stomp 落地 / focus 不被 158 夹 / 回 L3",
      Math.abs(level.base3.h - 200) < 1e-6 && Math.abs(level.base3.boundary - 49132) < 1e-6 &&
        level.set4 && level.set4.switched === true && level.l4.level === 4 &&
        Math.abs(level.l4.h - 1200) < 1e-6 && Math.abs(level.l4.boundary - 49048.8) < 1e-6 &&
        Math.abs(level.l4.speed - 0.32) < 1e-6 && level.l4.mode === "ik" &&
        level.l4.landed && level.l4.landed.type === "stomp" &&
        near(level.l4.landed.power, 0.83, 1e-6) && level.l4.stepDelta >= 1 &&
        Array.isArray(level.focusP) && Math.abs(level.focusP[0] - 20000) < 1 &&
        level.set3 && level.set3.switched === true && level.l3b.level === 3 &&
        Math.abs(level.l3b.h - 200) < 1e-6 && Math.abs(level.l3b.boundary - 49132) < 1e-6 &&
        Math.abs(level.l3b.speed - 0.32) < 1e-6 && level.l3b.mode === "ik" &&
        level.cam4 && near(level.cam4.fov, 59, 1e-6) &&
        level.cam3 && near(level.cam3.fov, 59, 1e-6),
      level,
    );
  }

  const cameraGuard = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const c0 = d.hugeDebug().camera;
    d.setCamera({ yaw: 1.2, pitch: -0.7, distance: 900, target: { x: 100, y: 50, z: 100 } });
    const c1 = d.hugeDebug().camera;
    window.dispatchEvent(new Event("resize"));
    const c2 = d.hugeDebug().camera;
    return { c0, c1, c2, mode: p.state().mode };
  `);
  {
    const posEq = (a, b) => Array.isArray(a) && Array.isArray(b) &&
      Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6 && Math.abs(a[2] - b[2]) < 1e-6;
    check(
      "P2 IK 相机互斥：setCamera/resize 不覆盖 follow camera（pos/fov 不变）",
      cameraGuard.mode === "ik" &&
        posEq(cameraGuard.c0.pos, cameraGuard.c1.pos) && near(cameraGuard.c0.fov, cameraGuard.c1.fov, 1e-6) &&
        near(cameraGuard.c1.fov, 59, 1e-6) &&
        posEq(cameraGuard.c0.pos, cameraGuard.c2.pos) && near(cameraGuard.c0.fov, cameraGuard.c2.fov, 1e-6),
      cameraGuard,
    );
  }

  const uiClicks = await p2(`
    const p = window.__p2, d = p.d;
    const click = (id) => { const el = document.getElementById(id); if (!el) return false; el.click(); return true; };
    const out = { specials: [] };
    for (let i = 0; i < 5; i += 1) {
      p.start();
      const ok = click("ik-special-" + i);
      let hit = null;
      if (i === 1) {
        for (let k = 0; k < 200; k += 1) { d.advance(0.05); hit = (d.hitLog() || []).find((h) => h.kind === "grind"); if (hit) break; }
      } else {
        hit = p.until(i === 4 ? "jump" : "stomp", 0, 3000, 0.05);
      }
      const sa = p.state().action;
      out.specials.push({ i, ok, hitKind: hit ? hit.kind : null, special: sa ? sa.special : null });
    }
    p.start();
    click("walk-hold-go"); d.advance(1.0);
    const walkHits0 = (d.hitLog() || []).filter((h) => h.kind === "walk").length;
    click("walk-hold-stop"); d.advance(1.5);
    const walkHits1 = (d.hitLog() || []).filter((h) => h.kind === "walk").length;
    out.walkHold = { walkHits0, walkHits1, settled: p.state().settled };

    p.start(); d.advance(0.5);
    click("stance-crawl"); d.advance(2.2);
    const sc = p.state();
    click("stance-stand"); d.advance(2.2);
    const ss = p.state();
    out.stance = { crawlId: sc.stanceId, crawlPhase: sc.stancePhase, standId: ss.stanceId, standPhase: ss.stancePhase };

    p.start();
    click("expr-smile"); d.advance(0.2);
    const e1 = p.state().expression.target;
    click("expr-blush"); d.advance(0.2);
    const e2 = p.state().expression.target;
    click("expr-neutral"); d.advance(0.2);
    const e3 = p.state().expression.target;
    out.expr = { smile: e1, blush: e2, neutral: e3 };

    p.start();
    click("ik-step"); d.advance(0.1);
    out.step = { step1: p.state().step, fov1: d.hugeDebug().camera.fov };
    click("ik-step"); d.advance(0.1);
    out.step.step2 = p.state().step;
    out.step.fov2 = d.hugeDebug().camera.fov;
    return out;
  `);
  check(
    "P2 HUD 真实 click：special0-4 / walk-hold / stance / expr / ik-step 全部接线",
    uiClicks.specials.length === 5 &&
      uiClicks.specials.every((r) => r.ok === true && r.hitKind === (r.i === 1 ? "grind" : r.i === 4 ? "jump" : "stomp") && r.special === r.i) &&
      uiClicks.walkHold.walkHits0 > 0 && uiClicks.walkHold.walkHits1 === uiClicks.walkHold.walkHits0 &&
      uiClicks.walkHold.settled === true &&
      uiClicks.stance.crawlId === "crawl" && uiClicks.stance.crawlPhase === "stable" &&
      uiClicks.stance.standId === "stand" && uiClicks.stance.standPhase === "stable" &&
      uiClicks.expr.smile[1] >= 0.999 && uiClicks.expr.blush[1] <= 0.001 && uiClicks.expr.blush[2] >= 0.999 &&
      uiClicks.expr.neutral.every((v) => v <= 0.001) &&
      uiClicks.step.step1 === true && near(uiClicks.step.fov1, 68, 1e-6) &&
      uiClicks.step.step2 === false && near(uiClicks.step.fov2, 59, 1e-6),
    uiClicks,
  );

  // screenshots
  const shotList = ["stomp", "charge", "jump", "special1", "crawl", "expression", "stepAim", "grind"].map((k) => shots[k]);
  const nonMono = shotList.every((s) => s.bytes > 20000 && s.stats.maxL - s.stats.minL > 20 && s.stats.distinct >= 8);
  check(
    "P2 真 GPU 截图 ≥8 张（stomp/charge/jump/special1/crawl/expression/step-aim/grind）非空非单色",
    nonMono,
    shotList.map(shotMeta),
  );
  const aimDiff = diffStats(shots.aimOff.img, shots.charge.img);
  const stepDiff = diffStats(shots.stepAimOff.img, shots.stepAim.img);
  check(
    "P2 截图差异：charge aim vs 无 aim / step drag aim vs 无 aim（changed ratio > 5%）",
    aimDiff.ratio > 0.05 && stepDiff.ratio > 0.05,
    { aimDiff, stepDiff },
  );

  const cleanup = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const orig = document.exitPointerLock;
    let calls = 0;
    document.exitPointerLock = function () {
      calls += 1;
      if (orig) { try { return orig.apply(document, arguments); } catch (e) {} }
    };
    d.setIkMode(false);
    const afterOff = calls;
    const disp = d.dispose();
    const afterDispose = calls;
    document.exitPointerLock = orig;
    return {
      afterOff, afterDispose,
      listenersRemoved: disp ? disp.listenersRemoved : null,
      touchPad: !!document.getElementById("touchPad"),
    };
  `);
  check(
    "P2 清理：exitPointerLock 幂等调用 + dispose listenersRemoved=36（ui27+resize/pagehide2+ikInput7，orbit 碰撞回调已删）",
    cleanup.afterOff === 1 && cleanup.afterDispose === 2 && cleanup.listenersRemoved === 36,
    cleanup,
  );

  return {
    checks,
    shots: Object.fromEntries(Object.entries(shots).map(([k, v]) => [k, shotMeta(v)])),
    shotDiff: { aim: aimDiff, step: stepDiff },
  };
}

const TOUCH_LABELS = ["重踏", "旋碾", "三连踏", "高抬腿", "跳踩"];

async function touchScenario(cdp) {
  const checks = [];
  const shots = {};
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  const p2 = async (body) =>
    JSON.parse(await cdp.evalJson("JSON.stringify((() => { " + body + " })())"));
  await cdp.evalJson(P2_LIB);

  const mapGate = await p2(`
    const p = window.__p2, d = p.d;
    d.reset(); d.advance(0.2);
    const before = p.state();
    const info0 = d.touchInfo() || {};
    const root = document.getElementById("touchPad");
    const hidden0 = root ? (root.hidden || root.style.display === "none") : null;
    const hit0 = (p.hitLog() || []).length;
    const pd = (el, id) => {
      if (!el) return false;
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: id, pointerType: "touch", isPrimary: true }));
      return true;
    };
    const skillBtn = root ? root.querySelector('[data-act="skill0"]') : null;
    const modeBtn = root ? root.querySelector('[data-act="mode"]') : null;
    const stick = root ? root.querySelector('[data-act="stick"]') : null;
    const skillSent = pd(skillBtn, 71);
    const modeSent = pd(modeBtn, 72);
    const lookEv = root ? new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 74 }) : null;
    const lookPrevented = root ? (root.dispatchEvent(lookEv), lookEv.defaultPrevented) : null;
    if (stick) {
      const r = stick.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      stick.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 73, clientX: cx, clientY: cy, pointerType: "touch", isPrimary: true, buttons: 1 }));
      stick.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, cancelable: true, pointerId: 73, clientX: cx + 20, clientY: cy - 10, pointerType: "touch", isPrimary: true, buttons: 1 }));
    }
    d.advance(0.5);
    const after = p.state();
    const info1 = d.touchInfo() || {};
    if (stick) {
      stick.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerId: 73, clientX: 0, clientY: 0, pointerType: "touch", isPrimary: true }));
      stick.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, cancelable: true, pointerId: 73, pointerType: "touch", isPrimary: true }));
    }
    return {
      moved: Math.hypot(after.p[0] - before.p[0], after.p[2] - before.p[2]),
      action: after.action, step: after.step,
      hits: (p.hitLog() || []).length - hit0,
      mode0: before.mode, modeAfter: (p.meta().ik || {}).mode,
      hidden0, info0, info1, skillSent, modeSent, lookPrevented,
    };
  `);
  check(
    "P2 §3-17 touch 中央门控：map 模式下 #touchPad 隐藏/不拦截，skill/mode/摇杆不产生 IK 位移/动作",
    mapGate.hidden0 === true && mapGate.info0.mounted === true && mapGate.info0.active === false && mapGate.info0.visible === false &&
      mapGate.mode0 === "map" && mapGate.modeAfter === "map" &&
      mapGate.moved < 1e-6 && mapGate.action === null && mapGate.step === false && mapGate.hits === 0 &&
      mapGate.skillSent === true && mapGate.modeSent === true && mapGate.lookPrevented === false,
    mapGate,
  );

  const init = await p2(`
    const p = window.__p2, d = p.d;
    const start = p.start();
    const info = d.touchInfo() || {};
    const root = document.getElementById("touchPad");
    return {
      start, info,
      hasRoot: !!root,
      rootHidden: root ? root.hidden : null,
      htmlTouch: document.documentElement.classList.contains("touch"),
      canvasTotal: document.querySelectorAll("canvas").length,
      skillsHidden: root && root.querySelector(".padSkills") ? root.querySelector(".padSkills").hidden : null,
      userParam: new URLSearchParams(location.search).get("user"),
    };
  `);
  const labelsOk = JSON.stringify(init.info.skillTexts || []) === JSON.stringify(TOUCH_LABELS);
  check(
    "§3-17 touch：?touch=1 挂载 #touchPad + .touch + 单 canvas + 文案/角色",
    init.hasRoot === true && init.rootHidden === false && init.htmlTouch === true && init.canvasTotal === 1 &&
      init.userParam === "probe-p2" &&
      init.start && init.start.mode && init.start.mode.ikMode === true &&
      init.info.supported === true && init.info.mounted === true &&
      init.info.active === true && init.info.visible === true &&
      init.info.id === "touchPad" && init.info.htmlTouch === true &&
      init.info.role === "giant" &&
      init.info.modeText === "G 模式" && init.info.jumpText === "跳踩" && init.info.primaryText === "蓄力" &&
      init.info.skillsHidden === true && labelsOk,
    init,
  );

  const nippleMove = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const root = document.getElementById("touchPad");
    const stick = root.querySelector('[data-act="stick"]');
    const r = stick.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const before = p.state();
    const nippleEl = root.querySelector(".nipple");
    const frontEl = nippleEl ? nippleEl.querySelector(".front") : null;
    const frontBefore = frontEl ? frontEl.style.transform : null;
    const dbg = { start: 0, move: 0, docMove: 0 };
    stick.addEventListener("pointerdown", () => { dbg.start += 1; }, true);
    stick.addEventListener("pointermove", () => { dbg.move += 1; }, true);
    document.addEventListener("pointermove", () => { dbg.docMove += 1; }, true);
    const pe = (type, x, y) => stick.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 81, clientX: x, clientY: y,
      screenX: x, screenY: y, pageX: x, pageY: y,
      pointerType: "touch", isPrimary: true, buttons: 1, pressure: 0.5,
    }));
    pe("pointerdown", cx, cy);
    d.advance(0.05);
    const ds = p.state();
    const axisStart = (d.touchInfo() || {}).touchAxis || {};
    const pdoc = (type, x, y) => document.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 81, clientX: x, clientY: y,
      screenX: x, screenY: y, pageX: x, pageY: y,
      pointerType: "touch", isPrimary: true, buttons: 1, pressure: 0.5,
    }));
    pdoc("pointermove", cx + 18, cy - 10);
    const afterMoveState = d.touchInfo() || {};
    d.advance(0.5);
    const frontAfterMove = frontEl ? frontEl.style.transform : null;
    const mid = p.state(); const ti = d.touchInfo() || {};
    const axis = ti.touchAxis || {};
    const moved = Math.hypot(mid.p[0] - before.p[0], mid.p[2] - before.p[2]);
    pdoc("pointerup", cx + 18, cy - 10);
    const afterUpState = d.touchInfo() || {};
    d.advance(0.1);
    return {
      moved, axis, axisStart, dbg, rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      nipple: !!root.querySelector(".nipple"),
      nippleClass: nippleEl ? nippleEl.className : null,
      frontBefore, frontAfterMove,
      afterMoveAxis: afterMoveState.touchAxis || null,
      afterUpAxis: afterUpState.touchAxis || null,
      key: Object.keys(afterMoveState).join(","),
      dsAxis: ds.touchAxis || null,
      step: mid.step, action: mid.action, mode: mid.mode,
    };
  `);
  check(
    "P2 §3-17 touch 真实摇杆 move（nipplejs）：摇杆推动 touchAxis 非零并产生 IK 位移",
    nippleMove.mode === "ik" && nippleMove.step === false && nippleMove.action === null &&
      (Math.abs(nippleMove.axis.x || 0) + Math.abs(nippleMove.axis.z || 0)) > 0.05 &&
      nippleMove.moved > 0.1,
    nippleMove,
  );

  const menu = await p2(`
    const p = window.__p2, d = p.d;
    const root = document.getElementById("touchPad");
    const special = root.querySelector('[data-act="special"]');
    special.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1 }));
    const skills = root.querySelector(".padSkills");
    return {
      hidden: skills.hidden,
      buttons: Array.from(skills.querySelectorAll("button")).map((b) => ({ act: b.dataset.act, text: b.textContent })),
    };
  `);
  shots.touch = await capturePng(cdp, "ik-p2-touch.png");
  check(
    "§3-17 touch special 菜单：点击后展开 5 项 skill0..4 文案",
    menu.hidden === false && JSON.stringify(menu.buttons.map((b) => b.text)) === JSON.stringify(TOUCH_LABELS) &&
      menu.buttons.every((b, i) => b.act === "skill" + i),
    menu,
  );

  const skills = await p2(`
    const p = window.__p2, d = p.d;
    const root = document.getElementById("touchPad");
    const out = [];
    const pd = (el, id) => el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: id }));
    const pu = (el, id) => el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerId: id }));
    const specialBtn = root.querySelector('[data-act="special"]');
    for (let i = 0; i < 5; i += 1) {
      p.start();
      const hit0 = p.hitLog().length; const imp0 = p.info().impactCount || 0;
      const s0 = p.state(); const h = s0.h; const p0 = s0.p.slice();
      pd(specialBtn, 21 + i);
      const btn = root.querySelector('[data-act="skill' + i + '"]');
      const visible = !!(btn && !btn.closest("[hidden]"));
      pd(btn, 31 + i);
      pu(btn, 31 + i);
      let hit = null;
      let midLanded = null;
      if (i === 1) {
        for (let k = 0; k < 200; k += 1) { d.advance(0.05); hit = p.hitLog().slice(hit0).find((x) => x.kind === "grind"); if (hit) break; }
        for (let k = 0; k < 80; k += 1) { d.advance(0.05); if (!p.state().action) break; }
      } else if (i === 2) {
        for (let k = 0; k < 160; k += 1) { d.advance(0.025); if (p.hitLog().slice(hit0).filter((x) => x.kind === "stomp").length >= 3) break; }
        hit = p.hitLog().slice(hit0).find((x) => x.kind === "stomp") || null;
      } else {
        if (i === 3) {
          d.advance(1.0);
          const sm = p.state();
          midLanded = sm.action ? { special: sm.action.special ?? null, landed: sm.action.landed } : null;
        }
        hit = p.until(i === 4 ? "jump" : "stomp", hit0, 3000, 0.05);
      }
      const hits = p.hitLog().slice(hit0).map((x) => ({ kind: x.kind, power: x.power, d: x.d }));
      const s = p.state();
      out.push({
        i, visible, hit, hits, hitCount: hits.length, h, midLanded,
        moved: Math.hypot(s.p[0] - p0[0], s.p[2] - p0[2]),
        impactDelta: (p.info().impactCount || 0) - imp0,
        particles: p.particle(),
        actionSpecial: s.action ? s.action.special : null,
        driver: (p.meta().ik || {}).driver,
      });
    }
    return out;
  `);
  const expectedPowers = [[1], null, [0.45, 0.665, 0.88], [1], [1]];
  for (let i = 0; i < 5; i += 1) {
    const r = (skills || [])[i] || {};
    const okBase = r.visible === true && r.hit && r.hitCount >= 1 && r.impactDelta >= 1 &&
      (r.particles && r.particles.instances || 0) > 0 && r.driver === "ik";
    let okSkill = okBase;
    if (i === 1) {
      const rMin = (r.h || 0) * 0.25;
      const rMax = (r.h || 0) * (0.25 + 0.085 * 1.15);
      const grindHits = (r.hits || []).filter((x) => x.kind === "grind");
      okSkill = okBase && r.hit.kind === "grind" && (r.hits || []).some((x) => x.kind === "stomp") &&
        grindHits.length >= 1 && grindHits.every((x) => x.d >= rMin - 1e-4 && x.d <= rMax + 1e-4);
    } else {
      const exp = expectedPowers[i];
      const pows = (r.hits || []).map((x) => x.power);
      const kindOk = i === 4 ? r.hit.kind === "jump" : r.hit.kind === "stomp";
      okSkill = okBase && kindOk && pows.length === exp.length && exp.every((v, k) => near(pows[k], v, 1e-6));
      if (i === 3) okSkill = okSkill && r.midLanded && r.midLanded.special === 3 && r.midLanded.landed === false;
      if (i === 4) okSkill = okSkill && r.moved > (r.h || 0) * 0.25 && r.moved < (r.h || 0) * 0.4;
    }
    check(
      `§3-17 touch skill${i}（${TOUCH_LABELS[i]}）：按钮可见可点 / hit+impact+particles / 特征正确`,
      okSkill,
      r,
    );
  }

  const mode = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const root = document.getElementById("touchPad");
    const modeBtn = root.querySelector('[data-act="mode"]');
    const pd = (id) => modeBtn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: id }));
    pd(91);
    const info1 = d.touchInfo() || {};
    const s1 = p.state();
    pd(92);
    const info2 = d.touchInfo() || {};
    const s2 = p.state();
    return {
      step1: s1.step, step2: s2.step,
      role1: info1.role, modeText1: info1.modeText,
      role2: info2.role, modeText2: info2.modeText,
    };
  `);
  check(
    "§3-17 touch mode：点击切 step / role=step+3P，再点回 giant+G 模式",
    mode.step1 === true && mode.role1 === "step" && mode.modeText1 === "3P" &&
      mode.step2 === false && mode.role2 === "giant" && mode.modeText2 === "G 模式",
    mode,
  );

  const touchShotOk = shots.touch.bytes > 20000 &&
    shots.touch.stats.maxL - shots.touch.stats.minL > 20 && shots.touch.stats.distinct >= 8;
  check(
    "§3-17 touch 截图非空非单色（真 GPU）",
    touchShotOk,
    shotMeta(shots.touch),
  );

  const cleanup = await p2(`
    const p = window.__p2, d = p.d;
    p.start();
    const orig = document.exitPointerLock;
    let calls = 0;
    document.exitPointerLock = function () {
      calls += 1;
      if (orig) { try { return orig.apply(document, arguments); } catch (e) {} }
    };
    d.setIkMode(false);
    const afterOff = calls;
    const disp = d.dispose();
    const afterDispose = calls;
    document.exitPointerLock = orig;
    return {
      afterOff, afterDispose,
      listenersRemoved: disp ? disp.listenersRemoved : null,
      touchPadGone: !document.getElementById("touchPad"),
      htmlTouch: document.documentElement.classList.contains("touch"),
      info: d.touchInfo() || {},
    };
  `);
  check(
    "P2 清理 §3-17 touch：dispose 移除 12 DOM+2 manager 监听并移除 .touch/#touchPad；exitPointerLock 幂等",
    cleanup.afterOff === 1 && cleanup.afterDispose === 2 && cleanup.listenersRemoved === 50 &&
      cleanup.touchPadGone === true && cleanup.htmlTouch === false && cleanup.info.mounted === false,
    cleanup,
  );

  return { checks, shots: { touch: shotMeta(shots.touch) } };
}

const mode = process.env.IK_PROBE_CHILD || "";
if (!mode) {
  const self = fileURLToPath(import.meta.url);
  fs.mkdirSync(outDir, { recursive: true });
  const pcOut = path.join(outDir, "report-ik-skills-probe-pc.json");
  const touchOut = path.join(outDir, "report-ik-skills-probe-touch.json");
  const runChild = (childMode, outFile) => {
    const res = spawnSync(process.execPath, [self], {
      cwd: demoRoot,
      env: { ...process.env, IK_PROBE_CHILD: childMode, PROBE_OUT: outFile },
      encoding: "utf8",
      timeout: 900000,
      maxBuffer: 128 * 1024 * 1024,
    });
    let report = null;
    try { report = JSON.parse(fs.readFileSync(outFile, "utf8")); } catch { /* ignore */ }
    return {
      status: res.status,
      report,
      error: res.error ? String(res.error) : null,
      stderrTail: (res.stderr || "").slice(-1200),
    };
  };
  const pc = runChild("pc", pcOut);
  const touch = runChild("touch", touchOut);
  const ok = !!(
    pc.report && pc.report.ok && touch.report && touch.report.ok &&
    pc.status === 0 && touch.status === 0
  );
  for (const role of ["pc", "touch"]) {
    const r = role === "pc" ? pc : touch;
    if (!r.report) {
      console.log("FAIL [" + role + "] no report status=" + r.status + " err=" + (r.error || "") + " stderr=" + r.stderrTail);
      continue;
    }
    for (const c of r.report.checks || []) {
      console.log((c.ok ? "PASS" : "FAIL") + " [" + role + "] " + c.name);
    }
  }
  const combined = {
    scenario: "ik-skills-probe",
    ok,
    children: {
      pc: { file: pcOut, ok: !!(pc.report && pc.report.ok), checks: pc.report ? pc.report.checks || [] : [] },
      touch: { file: touchOut, ok: !!(touch.report && touch.report.ok), checks: touch.report ? touch.report.checks || [] : [] },
    },
    shots: {
      pc: pc.report && pc.report.detail ? pc.report.detail.shots || null : null,
      touch: touch.report && touch.report.detail ? touch.report.detail.shots || null : null,
    },
  };
  fs.writeFileSync(path.join(outDir, "report-ik-skills-probe.json"), JSON.stringify(combined, null, 2), "utf8");
  const pcChecks = combined.children.pc.checks;
  const touchChecks = combined.children.touch.checks;
  console.log(
    (ok ? "PASS" : "FAIL") + " ik-skills-probe pc=" +
      pcChecks.filter((c) => c.ok).length + "/" + pcChecks.length +
      " touch=" + touchChecks.filter((c) => c.ok).length + "/" + touchChecks.length,
  );
  process.exit(ok ? 0 : 1);
} else if (mode === "pc") {
  await runMinimalProbe("ik-skills-probe", pcScenario, { query: "?shot=1&user=probe-p2" });
} else if (mode === "touch") {
  await runMinimalProbe("ik-skills-probe-touch", touchScenario, { query: "?shot=1&touch=1&user=probe-p2" });
}
