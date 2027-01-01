// branch-justification: ①本文件复刻 vendor B7 的 part kind（inner/fixture/furniture）与 item 类型字面量
//   分支，这些是冻结 oracle 的数据判别字段；②改成配置字段会偏离 vendor fixture、无法通过 GEN_FULL 对拍。
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  MeshBasicMaterial,
  SRGBColorSpace,
  type Texture,
} from "three";
import type { GenApi } from "./api";
import { INTERIOR_ART_COLORS } from "../data/styles";
import { coordToGrid } from "../layout";
import type { Block, Item } from "../types";

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx || !ctx.beginPath) return null;
  return { canvas, ctx };
}

/** Vendor `L7(ctx)` (split@455? L89): draws the 16-cell 2048x1024 interior art atlas. */
export function L7(ctx: CanvasRenderingContext2D): void {
  const e = (a: string, ...r: [number, number, number, number]): void => {
    ctx.fillStyle = a;
    ctx.fillRect(...r);
  };
  const t = (a: string, r: number, l: number, c: number): void => {
    ctx.fillStyle = a;
    ctx.beginPath();
    ctx.arc(r, l, c, 0, Math.PI * 2);
    ctx.fill();
  };
  const s = (a: string, ...r: number[]): void => {
    ctx.fillStyle = a;
    ctx.beginPath();
    for (let l = 0; l < r.length; l += 2) ctx.lineTo(r[l], r[l + 1]);
    ctx.fill();
  };
  const n = "#fff2cb";
  const o = "#193741";
  for (let a = 0; a < 16; a += 1) {
    ctx.save();
    ctx.translate((a % 4) * 512, Math.floor(a / 4) * 256);
    ctx.beginPath();
    ctx.rect(0, 0, 512, 256);
    ctx.clip();
    if (a < 10) {
      e(o, 0, 0, 512, 256);
      e("#d7af6c", 24, 26, 8, 204);
      ctx.fillStyle = n;
      ctx.font = "bold 163px Arial";
      ctx.fillText(String(a + 1).padStart(2, "0"), 56, 182);
      ctx.font = "bold 46px Arial";
      ctx.fillText("LEVEL", 278, 143);
      ctx.font = "bold 21px Arial";
      ctx.fillText("BAY DISTRICT", 279, 181);
      for (let r = 0; r < 3; r += 1) e("#eeb561", 280 + r * 22, 85 - r * 13, 22, 13);
    } else if (a < 14) {
      const [r, l, c, d] = [
        ["#ffcf99", "#876078", "#44768b", "#fff4bb"],
        ["#78babe", "#346976", "#185165", "#ffca78"],
        ["#53577c", "#33314d", "#283655", "#ffa86f"],
        ["#e89a82", "#964352", "#4d6176", "#ffdc8c"],
      ][a - 10];
      e(n, 0, 0, 512, 256);
      e(r, 20, 18, 472, 220);
      const h = a % 2 ? 144 : 360;
      t(d, h, 107, 58);
      s(l, 20, 155, 20, 91, 74, 122, 150, 86, 280, 165, 395, 116, 492, 94, 492, 180, 20, 180);
      e(c, 20, 152, 472, 86);
      for (let f = 0; f < 19; f += 1) e(d, h - 36 + Math.sin(f * 12) * 29, 155 + f * 4, 70 - f * 2, 2);
      if (a % 2 === 0) {
        s(n, 154, 82, 154, 179, 88, 179);
        s(d, 162, 115, 162, 179, 210, 179);
        s(o, 76, 187, 228, 187, 205, 201, 104, 201);
        e(n, 40, 215, 168, 3);
        e(n, 162, 221, 92, 2);
      } else {
        for (let f = 0; f < 4; f += 1) e(f % 2 ? n : "#b04b38", 359 + f * 2, 138 - f * 23, 36 - f * 4, 23);
        s(o, 350, 68, 377, 46, 404, 68);
        s(o, 290, 178, 371, 145, 442, 162, 492, 138, 492, 190, 290, 190);
      }
    } else {
      e(a === 14 ? "#303c47" : "#285662", 0, 0, 512, 256);
      e(a === 14 ? "#c76a42" : "#32918e", 14, 14, 484, 35);
      for (let r = 0; r < 7; r += 1) e("#c8e4de", 22, 72 + 23 * r, 88 + Math.sin(r * 8) * 34, 9);
      for (let r = 0; r < 9; r += 1) {
        const l = 64 + Math.cos(r * 2) * 58;
        e(r % 3 ? "#5ab0a8" : "#ffc875", 184 + r * 34, 219 - l, 22, l);
      }
    }
    ctx.restore();
  }
}

/** Vendor `nh(w, h, draw)`: canvas texture (null when no DOM canvas). */
function nh(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Texture | null {
  const made = makeCanvas(w, h);
  if (!made) return null;
  draw(made.ctx);
  const texture = new CanvasTexture(made.canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Vendor `R7(i)` (split@47803 L90): interiorArt + lampGlow materials. */
export function R7(target: { mats: Record<string, unknown> }): void {
  const interiorArt = new MeshBasicMaterial({ map: nh(2048, 1024, L7) ?? undefined });
  interiorArt.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <color_vertex>",
      `#include <color_vertex>
      #ifdef USE_INSTANCING_COLOR
        float printIndex=floor(instanceColor.r*15.+.5);
        vec2 cell=vec2(mod(printIndex,4.),3.-floor(printIndex*.25));
        vMapUv=.25*(cell+mix(vec2(.013),vec2(.987),vMapUv));
        vColor.xyz=vec3(instanceColor.g);
      #endif`,
    );
  };
  target.mats.interiorArt = interiorArt;
  target.mats.lampGlow = new MeshBasicMaterial({
    map:
      nh(128, 128, (ctx) => {
        const s = ctx.createRadialGradient(64, 64, 3, 64, 64, 63);
        s.addColorStop(0, "white");
        s.addColorStop(0.44, "rgba(255,216,149,.4)");
        s.addColorStop(1, "rgba(255,165,90,0)");
        ctx.fillStyle = s;
        ctx.fillRect(0, 0, 128, 128);
      }) ?? undefined,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    opacity: 0.22,
  });
}

/** Vendor `j7(item, color, x, y, z, w, h, d)`: overwrite color + scale/position matrix. */
export function j7(item: Item, color: number, x: number, y: number, z: number, w: number, h: number, d: number): void {
  item.c.setHex(color);
  item.m.makeScale(w, h, d).setPosition(x, y, z);
}

/**
 * Vendor `B7(i, e, style)` (split@? L99): sakura/traditional interior art decorator.
 * Mutates existing part items' colors/matrices and appends interiorArt/lampGlow items.
 */
export function B7(i: GenApi, e: Block, t: number): void {
  const [s, n, o, a, r] = INTERIOR_ART_COLORS[t];
  const l = (coordToGrid(e.x) % 10) + 3 * (coordToGrid(e.z) % 10) + t;
  const c = i.add.bind(i);
  const d = (
    h: { kind: string } & Parameters<GenApi["add"]>[8],
    f: number,
    u: number,
    p: number,
    m: number,
    g: number,
    y: number,
    b: number,
  ): unknown =>
    c("interiorArt", new Color(f / 15, f >= 14 ? 0.98 : 0.76, 0), u, p, m, g, y, 0.016, h, b);
  for (const h of e.parts) {
    const { x: f, y: u, z: p, f: m, items: g } = h;
    const y = p > e.z ? 1 : -1;
    const b = l + m + (y > 0 ? 1 : 0);
    if (h.kind === "inner") {
      // vendor B7 假设 inner≥2（仅普通楼路径 building.ts:221-224 两次 add），cy 路径只有 1 个 shoji
      // （facadeTraditional.ts:107-108），neon 保留 neon 未走 sakura 分支（spec.ts:76-81 → building.ts:265）。
      if (g.length > 0) g[0].c.setHex(s);
      if (g.length > 1) g[1].c.setHex(n);
      c("wall", n, f - 0.091, u - 1.17, p, 0.033, 0.96, h.d, h);
      c("wall", 14397300, f - 0.105, u - 0.674, p, 0.05, 0.046, h.d, h);
      c("wall", n, f - 0.102, u + 0.14, p + y * 0.65, 0.067, 1.33, 2.56, h);
      d(h, 10 + (b % 4), f - 0.143, u + 0.14, p + y * 0.65, 2.45, 1.22, -Math.PI / 2);
      d(h, m % 10, f - 0.085, u + 0.13, p - y * 1.49, 1.05, 0.53, -Math.PI / 2);
    } else if (h.kind === "fixture") {
      if (h.h > 0.04) {
        g[0].c.setHex(t === 5 ? 16774366 : 16768938);
        c("lampGlow", 16768691, f, u + 0.068, p, 4.3, 0.009, 3.1, h);
        c("wall", 5327430, f, u + 0.053, p, 2.37, 0.066, 0.37, h);
      } else {
        g[0].c.setHex(b % 2 ? r : a);
      }
    } else if (h.kind === "furniture" && h.h > 1.8) {
      g[0].c.setHex(n);
      for (let w = 1; w < g.length; w += 1) {
        const x = g[w];
        x.c.setHex([r, s, a, o, 11754308][(w * 7 + b) % 5]);
        const v = 0.27 + 0.034 * ((w * 3 + b) % 5);
        x.m.elements[5] = v;
        x.m.elements[13] += (v - 0.41) / 2;
      }
    } else if (h.kind === "furniture" && h.h < 0.9) {
      for (const w of g) w.c.setHex(o);
      c("wall", a, f + y * 0.84, u + 0.275, p - y * 0.08, 0.56, 0.51, 0.24, h, 0, -y * 0.18);
    } else if (h.kind === "furniture" && g.length === 7 && g[4].b.type === "light") {
      const w = u - h.h / 2;
      const x = (v: number, M: number, C: number, z: number, k: number, A: number, T: number, I: number): void =>
        j7(g[v], M, f + C, w + z, p + y * k, A, T, I);
      if ((m && [1, 5].includes(t)) || b % 3 === 0) {
        x(0, n, 0, 0.81, 0.25, 2.94, 0.12, 1.21);
        for (let v = 1; v < 3; v += 1) x(v, r, v === 1 ? -1.22 : 1.22, 0.39, 0.25, 0.13, 0.79, 1.11);
        x(3, 2174264, 0, 1.27, 0.44, 1.02, 0.61, 0.105);
        x(4, 7986869, 0.39, 1.005, 0.38, 0.067, 0.018, 0.022);
        x(5, r, 0, 0.25, -0.58, 0.66, 0.5, 0.6);
        x(6, o, 0, 0.75, -0.82, 0.66, 0.62, 0.115);
        d(h, 14 + (b % 2), f, w + 1.28, p + y * 0.38, 0.94, 0.482, y > 0 ? Math.PI : 0);
        c("wall", 3226695, f, w + 0.94, p + y * 0.44, 0.16, 0.18, 0.09, h);
      } else {
        x(0, s, 0, 0.97, 0, 2.98, 0.1, 1.74);
        x(1, n, 0, 0.5, 0, 2.85, 0.84, 1.63);
        x(2, r, 0, 0.06, 0, 2.71, 0.12, 1.5);
        x(3, a, 0, 0.67, -0.82, 2.84, 0.04, 0.024);
        x(4, 16768409, 0, 0.889, -0.821, 2.75, 0.042, 0.026);
        x(5, o, -0.56, 1.08, 0, 0.66, 0.12, 0.44);
        x(6, s, -0.52, 1.18, 0, 0.58, 0.08, 0.4);
        c("pole", a, f + 0.82, w + 1.18, p, 0.35, 0.32, 0.35, h);
        c("leaf", 6396004, f + 0.82, w + 1.41, p, 0.28, 0.31, 0.28, h, b);
      }
    }
  }
}
