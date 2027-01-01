'use strict';

let Hash = require("./Hash.bs.js");
let Noise = require("./Noise.bs.js");
let Belt_List = require("@rescript/runtime/lib/js/Belt_List.js");
let Belt_Array = require("@rescript/runtime/lib/js/Belt_Array.js");
let Stdlib_List = require("@rescript/runtime/lib/js/Stdlib_List.js");
let Stdlib_Array = require("@rescript/runtime/lib/js/Stdlib_Array.js");

function gridSideOf(size) {
  return Math.floor(size / 64.0) | 0;
}

function forestMask(site) {
  let half = (site.maxX - site.minX) / 2.0;
  let side = gridSideOf(half * 2.0);
  let total = side * side | 0;
  let mask = Stdlib_Array.make(total, false);
  let fbmAt = (i, j) => Noise.fbm(site.regionSeed, i * 0.16, j * 0.16, 4, 167);
  for (let j = 0; j < side; ++j) {
    for (let i = 0; i < side; ++i) {
      if (fbmAt(i, j) > 0.52) {
        Belt_Array.set(mask, (j * side | 0) + i | 0, true);
      }
    }
  }
  let next = Stdlib_Array.make(total, false);
  for (let j$1 = 0; j$1 < side; ++j$1) {
    for (let i$1 = 0; i$1 < side; ++i$1) {
      let self = mask[(j$1 * side | 0) + i$1 | 0];
      let count = 0;
      for (let dj = -1; dj <= 1; ++dj) {
        for (let di = -1; di <= 1; ++di) {
          if (di !== 0 || dj !== 0) {
            let ni = i$1 + di | 0;
            let nj = j$1 + dj | 0;
            if (ni >= 0 && ni < side && nj >= 0 && nj < side && mask[(nj * side | 0) + ni | 0]) {
              count = count + 1 | 0;
            }
          }
        }
      }
      let value = self ? count >= 1 : count >= 2;
      Belt_Array.set(next, (j$1 * side | 0) + i$1 | 0, value);
    }
  }
  return [
    next,
    side
  ];
}

function treesOfSite(site) {
  if (site.kind !== "nature") {
    return [];
  }
  let match = forestMask(site);
  let side = match[1];
  let mask = match[0];
  let out = /* [] */0;
  for (let j = 0; j < side; ++j) {
    for (let i = 0; i < side; ++i) {
      if (mask[(j * side | 0) + i | 0]) {
        let cellX = site.minX + (i + 0.5) * 64.0;
        let cellZ = site.minZ + (j + 0.5) * 64.0;
        for (let slot = 0; slot <= 1; ++slot) {
          let salt = slot * 31 | 0;
          let ux = Hash.unit3(site.regionSeed, (i << 1) + slot | 0, j, 17 + salt | 0);
          let uz = Hash.unit3(site.regionSeed, (i << 1) + slot | 0, j, 18 + salt | 0);
          let ur = Hash.unit3(site.regionSeed, (i << 1) + slot | 0, j, 19 + salt | 0);
          let uy = Hash.unit3(site.regionSeed, (i << 1) + slot | 0, j, 20 + salt | 0);
          let x = cellX + (ux * 2.0 - 1.0) * 64.0 * 0.3;
          let z = cellZ + (uz * 2.0 - 1.0) * 64.0 * 0.3;
          let resourceId = ur < 0.5 ? 50 : 60;
          let scale = resourceId === 60 ? 1.5 : 1.0;
          out = {
            hd: {
              x: x,
              z: z,
              resourceId: resourceId,
              yaw: uy * 6.283185307179586,
              scale: scale
            },
            tl: out
          };
        }
      }
    }
  }
  return Belt_List.toArray(Stdlib_List.reverse(out));
}

let treeCellSize = 64.0;

let threshold = 0.52;

exports.treeCellSize = treeCellSize;
exports.threshold = threshold;
exports.gridSideOf = gridSideOf;
exports.forestMask = forestMask;
exports.treesOfSite = treesOfSite;
/* No side effect */
