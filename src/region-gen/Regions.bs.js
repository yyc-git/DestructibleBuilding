'use strict';

let Hash = require("./Hash.bs.js");
let Noise = require("./Noise.bs.js");
let Belt_Array = require("@rescript/runtime/lib/js/Belt_Array.js");
let Stdlib_Array = require("@rescript/runtime/lib/js/Stdlib_Array.js");

let kindCity = "city";

let kindTown = "town";

let kindNature = "nature";

function footprintOf(kind) {
  switch (kind) {
    case "city" :
      return 2048.0;
    case "town" :
      return 384.0;
    default:
      return 1024.0;
  }
}

function indexOf(cx, cy) {
  return (cy << 4) + cx | 0;
}

let sortedCopy = ((function(arr){ return arr.slice().sort(function(a,b){ return a - b; }); }));

function scoreOf(seed, cx, cy) {
  let n = Noise.value2(seed, cx * 0.37 + 11.3, cy * 0.37 + 7.1, 78);
  let h = Hash.unit3(seed, cx, cy, 81);
  return 0.65 * n + 0.35 * h;
}

let kindCacheSeed = {
  contents: -1
};

let kindCache = {
  contents: Stdlib_Array.make(256, kindTown)
};

function kindGrid(seed) {
  if (kindCacheSeed.contents === seed) {
    return kindCache.contents;
  }
  let scores = Stdlib_Array.make(256, 0.0);
  for (let cy = 0; cy <= 15; ++cy) {
    for (let cx = 0; cx <= 15; ++cx) {
      Belt_Array.set(scores, indexOf(cx, cy), scoreOf(seed, cx, cy));
    }
  }
  let sorted = sortedCopy(scores);
  let tCity = sorted[63];
  let tTown = sorted[153];
  let kinds = Stdlib_Array.make(256, kindNature);
  for (let cy$1 = 0; cy$1 <= 15; ++cy$1) {
    for (let cx$1 = 0; cx$1 <= 15; ++cx$1) {
      let sc = scores[indexOf(cx$1, cy$1)];
      let k = sc <= tCity ? kindCity : (
          sc <= tTown ? kindTown : kindNature
        );
      Belt_Array.set(kinds, indexOf(cx$1, cy$1), k);
    }
  }
  let ci = indexOf(8, 8);
  Belt_Array.set(kinds, ci, kindCity);
  kindCacheSeed.contents = seed;
  kindCache.contents = kinds;
  return kinds;
}

function siteOf(seed, cx, cy) {
  let kind = kindGrid(seed)[indexOf(cx, cy)];
  let half = footprintOf(kind) / 2.0;
  let baseX = 49152 * -1.0 + (cx + 0.5) * 6144;
  let baseZ = 49152 * -1.0 + (cy + 0.5) * 6144;
  let jxRaw = (Hash.unit3(seed, cx, cy, 106) * 2.0 - 1.0) * 256.0;
  let jzRaw = (Hash.unit3(seed, cx, cy, 107) * 2.0 - 1.0) * 256.0;
  let away = half < 1024.0 ? half : 1024.0;
  let isWest = cx === 7 && (cy === 8 || cy === 7);
  let isSouth = cy === 7 && (cx === 8 || cx === 7);
  let jx = isWest ? -1.0 * away : jxRaw;
  let jz = isSouth ? -1.0 * away : jzRaw;
  let isCenter = cx === 8 && cy === 8;
  let cxw = isCenter ? 0.0 : baseX + jx;
  let czw = isCenter ? 0.0 : baseZ + jz;
  return {
    id: "r:" + String(cx) + "," + String(cy),
    kind: kind,
    cellCol: cx,
    cellRow: cy,
    centerX: cxw,
    centerZ: czw,
    minX: cxw - half,
    minZ: czw - half,
    maxX: cxw + half,
    maxZ: czw + half,
    regionSeed: Hash.positive(Hash.mix32(seed, 29287, cx, cy)),
    styleSeed: Hash.positive(Hash.mix32(seed, 21332, cx, cy))
  };
}

function cellColOfX(x) {
  let c = Math.floor((x + 49152) / 6144) | 0;
  if (c < 0) {
    return 0;
  } else if (c >= 16) {
    return 15;
  } else {
    return c;
  }
}

function cellRowOfZ(z) {
  let r = Math.floor((z + 49152) / 6144) | 0;
  if (r < 0) {
    return 0;
  } else if (r >= 16) {
    return 15;
  } else {
    return r;
  }
}

function generate(seed) {
  let out = Stdlib_Array.make(256, siteOf(seed, 0, 0));
  for (let cy = 0; cy <= 15; ++cy) {
    for (let cx = 0; cx <= 15; ++cx) {
      Belt_Array.set(out, indexOf(cx, cy), siteOf(seed, cx, cy));
    }
  }
  return out;
}

function siteAtCell(seed, cx, cy) {
  let c = cx < 0 ? 0 : (
      cx >= 16 ? 15 : cx
    );
  let r = cy < 0 ? 0 : (
      cy >= 16 ? 15 : cy
    );
  return siteOf(seed, c, r);
}

function siteAtPoint(seed, x, z) {
  return siteAtCell(seed, cellColOfX(x), cellRowOfZ(z));
}

function provinceOf(cx, cy) {
  let pc = cx / 4 | 0;
  let pr = cy / 4 | 0;
  return (pr << 2) + pc | 0;
}

function statsOf(sites) {
  let city = {
    contents: 0
  };
  let town = {
    contents: 0
  };
  let nature = {
    contents: 0
  };
  sites.forEach(s => {
    if (s.kind === kindCity) {
      city.contents = city.contents + 1 | 0;
    } else if (s.kind === kindTown) {
      town.contents = town.contents + 1 | 0;
    } else {
      nature.contents = nature.contents + 1 | 0;
    }
  });
  return {
    cells: sites.length,
    provinces: 16,
    city: city.contents,
    town: town.contents,
    nature: nature.contents
  };
}

let regionCell = 6144;

let worldSize = 98304;

let worldHalf = 49152;

let provinceSize = 24576;

let townSize = 384;

let citySize = 2048;

let natureSize = 1024;

let gapMin = 2048;

let cellsSide = 16;

let centerCellCol = 8;

let centerCellRow = 8;

let provinceCount = 16;

exports.regionCell = regionCell;
exports.worldSize = worldSize;
exports.worldHalf = worldHalf;
exports.provinceSize = provinceSize;
exports.townSize = townSize;
exports.citySize = citySize;
exports.natureSize = natureSize;
exports.gapMin = gapMin;
exports.cellsSide = cellsSide;
exports.kindCity = kindCity;
exports.kindTown = kindTown;
exports.kindNature = kindNature;
exports.footprintOf = footprintOf;
exports.centerCellCol = centerCellCol;
exports.centerCellRow = centerCellRow;
exports.indexOf = indexOf;
exports.sortedCopy = sortedCopy;
exports.scoreOf = scoreOf;
exports.kindCacheSeed = kindCacheSeed;
exports.kindCache = kindCache;
exports.kindGrid = kindGrid;
exports.siteOf = siteOf;
exports.cellColOfX = cellColOfX;
exports.cellRowOfZ = cellRowOfZ;
exports.generate = generate;
exports.siteAtCell = siteAtCell;
exports.siteAtPoint = siteAtPoint;
exports.provinceOf = provinceOf;
exports.provinceCount = provinceCount;
exports.statsOf = statsOf;
/* kindCache Not a pure module */
