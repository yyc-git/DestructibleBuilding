'use strict';

let Hash = require("./Hash.bs.js");
let Js_dict = require("@rescript/runtime/lib/js/Js_dict.js");
let Regions = require("./Regions.bs.js");
let Belt_List = require("@rescript/runtime/lib/js/Belt_List.js");
let Belt_Array = require("@rescript/runtime/lib/js/Belt_Array.js");
let Stdlib_List = require("@rescript/runtime/lib/js/Stdlib_List.js");

function mstEdges(seed, sites) {
  let n = sites.length;
  let visited = Belt_Array.make(n, false);
  let minDist = Belt_Array.make(n, 1.0e18);
  let parent = Belt_Array.make(n, -1);
  let root = Regions.indexOf(Regions.centerCellCol, Regions.centerCellRow);
  let start = root >= 0 && root < n ? root : 0;
  Belt_Array.set(minDist, start, 0.0);
  let edges = /* [] */0;
  for (let _step = 0; _step < n; ++_step) {
    let best = -1;
    let bestD = 1.0e18;
    let bestTie = -1;
    for (let i = 0; i < n; ++i) {
      if (visited[i] === false) {
        let d = minDist[i];
        let tie = Hash.hashInt(seed, i, parent[i] + 7 | 0, 2029);
        if (best === -1 || d < bestD || d === bestD && tie > bestTie) {
          best = i;
          bestD = d;
          bestTie = tie;
        }
      }
    }
    let u = best;
    if (u >= 0) {
      Belt_Array.set(visited, u, true);
      let p = parent[u];
      if (p >= 0) {
        edges = {
          hd: [
            p,
            u
          ],
          tl: edges
        };
      }
      let su = sites[u];
      for (let v = 0; v < n; ++v) {
        if (visited[v] === false) {
          let sv = sites[v];
          let w = Hash.fabs(su.centerX - sv.centerX) + Hash.fabs(su.centerZ - sv.centerZ);
          if (w < minDist[v]) {
            Belt_Array.set(minDist, v, w);
            Belt_Array.set(parent, v, u);
          }
        }
      }
    }
  }
  return Stdlib_List.reverse(edges);
}

function gridColOfX(x) {
  return Math.floor((x + Regions.worldHalf) / 32.0) | 0;
}

function gridRowOfZ(z) {
  return Math.floor((z + Regions.worldHalf) / 32.0) | 0;
}

function tileCenterX(col) {
  return col * 32.0 - Regions.worldHalf + 32.0 / 2.0;
}

function tileCenterZ(row) {
  return row * 32.0 - Regions.worldHalf + 32.0 / 2.0;
}

function generate(seed, sites) {
  let edges = mstEdges(seed, sites);
  let seen = {};
  let tiles = {
    contents: /* [] */0
  };
  let pushTile = (col, row, tileId, dir) => {
    let key = String(col) + "," + String(row);
    let match = Js_dict.get(seen, key);
    if (match !== undefined) {
      return;
    } else {
      seen[key] = true;
      tiles.contents = {
        hd: {
          x: tileCenterX(col),
          z: tileCenterZ(row),
          tileId: tileId,
          dir: dir,
          width: 32.0
        },
        tl: tiles.contents
      };
      return;
    }
  };
  let emitLoop = (from, to, fixed, horizontal) => {
    let step = to >= from ? 1 : -1;
    let cur = from;
    while (cur !== to) {
      cur = cur + step | 0;
      let atEnd = cur === to;
      if (horizontal) {
        pushTile(cur, fixed, atEnd ? 1 : 6, 0);
      } else {
        pushTile(fixed, cur, atEnd ? 1 : 7, 1);
      }
    };
  };
  Stdlib_List.forEach(edges, param => {
    let b = param[1];
    let a = param[0];
    let sa = sites[a];
    let sb = sites[b];
    let colA = gridColOfX(sa.centerX);
    let rowA = gridRowOfZ(sa.centerZ);
    let colB = gridColOfX(sb.centerX);
    let rowB = gridRowOfZ(sb.centerZ);
    let xFirst = Hash.lowBit(Hash.mix32(seed, a, b, 15)) === 0;
    pushTile(colA, rowA, 1, 0);
    if (xFirst) {
      emitLoop(colA, colB, rowA, true);
      return emitLoop(rowA, rowB, colB, false);
    } else {
      emitLoop(rowA, rowB, colA, false);
      return emitLoop(colA, colB, rowB, true);
    }
  });
  return Belt_List.toArray(Stdlib_List.reverse(tiles.contents));
}

let roadWidth = 32.0;

let tileGrid = 32.0;

exports.roadWidth = roadWidth;
exports.tileGrid = tileGrid;
exports.mstEdges = mstEdges;
exports.gridColOfX = gridColOfX;
exports.gridRowOfZ = gridRowOfZ;
exports.tileCenterX = tileCenterX;
exports.tileCenterZ = tileCenterZ;
exports.generate = generate;
/* Regions Not a pure module */
