// 常驻门禁：demo 全目录不得出现任何原版 bundle 直接引用/残留标识（8 类禁用词，动态拼装避免自命中）。
// 源码扫描跳过 node_modules/out/dist 与二进制资源；重建产物只扫 dist/index.html + dist/bundle.js 文本（全量 dist 含素材，逐个读入易耗时/噪声）。
import fs from "node:fs";
import path from "node:path";

const demoRoot = path.resolve(__dirname, "..");
const SKIP_DIRS = new Set(["node_modules", "out", "dist", ".git"]);
const SKIP_EXT = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".glb",
  ".pmx",
  ".vmd",
  ".bin",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".map",
]);
const BANNED = [
  ["arena", "vendor"].join("-"),
  ["arena", "raw", "js"].join("."),
  ["arena", "build-destroy", "js"].join("."),
  ["ddb3", "ba3af6044c07"].join(""),
  ["three", "r159", "shim.js"].join("-"),
  ["engine", "ygzpoXzu.js"].join("-"),
  ["ORACLE", "VERSION"].join("_"),
  ["vendor", "Version"].join(""),
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, out);
    } else if (!SKIP_EXT.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

describe("demo 零原版 bundle 直接引用门禁", () => {
  test("全目录 8 类禁用词命中数为 0", () => {
    const hits: string[] = [];
    for (const file of walk(demoRoot)) {
      const text = fs.readFileSync(file, "utf8");
      for (const token of BANNED) {
        let idx = text.indexOf(token);
        while (idx >= 0) {
          const line = text.slice(0, idx).split("\n").length;
          hits.push(`${path.relative(demoRoot, file)}:${line}:${token}`);
          idx = text.indexOf(token, idx + token.length);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  test("重建产物 dist/index.html + dist/bundle.js 8 类禁用词命中数为 0", () => {
    const hits: string[] = [];
    for (const rel of ["index.html", "bundle.js"]) {
      const file = path.join(demoRoot, "dist", rel);
      if (!fs.existsSync(file)) continue;
      const text = fs.readFileSync(file, "utf8");
      for (const token of BANNED) {
        let idx = text.indexOf(token);
        while (idx >= 0) {
          const line = text.slice(0, idx).split("\n").length;
          hits.push(`dist/${rel}:${line}:${token}`);
          idx = text.indexOf(token, idx + token.length);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
