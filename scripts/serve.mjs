#!/usr/bin/env node
/** serve.mjs — 静态服务 dist/，端口 7105 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, "dist");
const port = Number(process.argv[2] || process.env.PORT || 7105);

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

if (!fs.existsSync(path.join(dist, "index.html"))) {
  console.error("[serve] dist/index.html 不存在，请先 `npm run webpack`");
  process.exit(1);
}

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent((req.url || "/").split("?")[0]);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.join(dist, rel);
  const relCheck = path.relative(dist, file);
  if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
    res.writeHead(403);
    return res.end("forbidden");
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      return res.end(`404 ${rel}`);
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(buf);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[serve] demo: http://127.0.0.1:${port}/   (root=${dist})`);
});
