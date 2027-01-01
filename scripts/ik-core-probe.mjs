#!/usr/bin/env node
import { runMinimalProbe } from "./minimal-render-probe-lib.mjs";

await runMinimalProbe(
  "ik-core-probe",
  async (cdp) => {
    const raw = await cdp.evalJson(
      `(async () => {
        const d = window.__demo;
        const snap = () => {
          const s = d.ikState();
          const legs = Array.isArray(s.legs) ? s.legs : [];
          return {
            h: s.h,
            worldBoundary: s.worldBoundary,
            walkSpeedFactor: s.walkSpeedFactor,
            p: s.p,
            mode: s.mode,
            session: s.session ? { ...s.session } : null,
            legs: legs.map((l) => ({ residual: l.residual, footWorld: l.footWorld, targetWorld: l.targetWorld })),
          };
        };
        const walk = (sec) => {
          d.setInput({ x: 0, z: -1 });
          d.advance(sec);
          d.releaseInput();
          return snap();
        };
        const out = {};
        d.reset();
        d.focus(20000, 0);
        out.focus = snap();
        out.l3Walk = walk(0.5);
        out.level3Meta = { level: d.meta().level, zoom: d.zoomState() };
        const set4 = d.setLevel(4);
        out.setLevel4 = set4;
        if (set4 && set4.switched) await d.stepTransition();
        d.advance(0.1);
        d.focus(20000, 0);
        out.l4 = { ...snap(), level: d.meta().level, zoom: d.zoomState() };
        out.l4Walk = walk(1.0);
        return JSON.stringify(out);
      })()`,
    );
    const res = JSON.parse(raw);
    const checks = [];
    const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
    const maxResidual = (s) => Math.max(...(s.legs || []).map((l) => l.residual));
    const moved = (a, b) => (a && b && Array.isArray(a.p) && Array.isArray(b.p) ? Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) : 0);
    const focus = res.focus || {};
    check(
      "focus(20000,0) 不被 158 夹：p.x≈20000 且 boundary=49132 / h=200 / speedFactor=0.32",
      Math.abs(focus.p[0] - 20000) < 1 &&
        Math.abs(focus.p[2]) < 1 &&
        Math.abs(focus.h - 200) < 1e-6 &&
        Math.abs(focus.worldBoundary - 49132) < 1e-6 &&
        Math.abs(focus.walkSpeedFactor - 0.32) < 1e-6,
      focus,
    );
    check(
      "L3 h=200 walk 0.5s 位移>0.5 且腿残差收敛 < 2.0*(200/44)=9.0909",
      moved(focus, res.l3Walk) > 0.5 && maxResidual(res.l3Walk) < (2.0 * 200) / 44,
      { moved: moved(focus, res.l3Walk), residualMax: maxResidual(res.l3Walk), snap: res.l3Walk },
    );
    const l4 = res.l4 || {};
    check(
      "setLevel(4) 注入 h=1200 / boundary=49048.8 / speedFactor=0.32 / meta.level=4",
      res.setLevel4 &&
        res.setLevel4.switched === true &&
        l4.level === 4 &&
        Math.abs(l4.h - 1200) < 1e-6 &&
        Math.abs(l4.worldBoundary - 49048.8) < 1e-6 &&
        Math.abs(l4.walkSpeedFactor - 0.32) < 1e-6,
      { setLevel4: res.setLevel4, l4 },
    );
    check(
      "L4 h=1200 walk 1.0s 位移>0.5 且腿残差收敛 < 2.0*(1200/44)=54.545",
      moved(l4, res.l4Walk) > 0.5 && maxResidual(res.l4Walk) < (2.0 * 1200) / 44,
      { moved: moved(l4, res.l4Walk), residualMax: maxResidual(res.l4Walk), snap: res.l4Walk },
    );
    return { checks, core: res };
  },
  { query: "?shot=1" },
);
