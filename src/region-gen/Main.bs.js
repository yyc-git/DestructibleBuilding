'use strict';

let Roads = require("./Roads.bs.js");
let Nature = require("./Nature.bs.js");
let Regions = require("./Regions.bs.js");
let Belt_List = require("@rescript/runtime/lib/js/Belt_List.js");
let Stdlib_List = require("@rescript/runtime/lib/js/Stdlib_List.js");

let cachedSeed = {
  contents: -1
};

let cachedMap = {
  contents: undefined
};

let cachedSitesSeed = {
  contents: -1
};

let cachedSites = {
  contents: undefined
};

function generateRegionMap(seed, worldSize) {
  let sites = cachedSites.contents;
  if (sites !== undefined && cachedSitesSeed.contents === seed) {
    return sites;
  }
  let sites$1 = Regions.generate(seed);
  cachedSitesSeed.contents = seed;
  cachedSites.contents = sites$1;
  return sites$1;
}

function fullMapOf(seed, worldSize) {
  let m = cachedMap.contents;
  if (m !== undefined && cachedSeed.contents === seed) {
    return m;
  }
  let sites = generateRegionMap(seed, worldSize);
  let roads = Roads.generate(seed, sites);
  let treeList = {
    contents: /* [] */0
  };
  sites.forEach(site => {
    if (site.kind !== Regions.kindNature) {
      return;
    }
    let trees = Nature.treesOfSite(site);
    trees.forEach(t => {
      treeList.contents = {
        hd: t,
        tl: treeList.contents
      };
    });
  });
  let forestTrees = Belt_List.toArray(Stdlib_List.reverse(treeList.contents));
  let m$1 = {
    sites: sites,
    roads: roads,
    forestTrees: forestTrees
  };
  cachedSeed.contents = seed;
  cachedMap.contents = m$1;
  return m$1;
}

function rectIntersects(r, minX, minZ, maxX, maxZ) {
  if (r.minX <= maxX && r.maxX >= minX && r.minZ <= maxZ) {
    return r.maxZ >= minZ;
  } else {
    return false;
  }
}

function queryRect(seed, worldSize, minX, minZ, maxX, maxZ) {
  let full = fullMapOf(seed, worldSize);
  let regions = full.sites.filter(r => rectIntersects(r, minX, minZ, maxX, maxZ));
  let inRect = (x, z) => {
    if (x >= minX && x <= maxX && z >= minZ) {
      return z <= maxZ;
    } else {
      return false;
    }
  };
  let roads = full.roads.filter(t => inRect(t.x, t.z));
  let forestTrees = full.forestTrees.filter(t => inRect(t.x, t.z));
  return {
    regions: regions,
    roads: roads,
    forestTrees: forestTrees
  };
}

function regionAt(seed, worldSize, x, z) {
  return Regions.siteAtPoint(seed, x, z);
}

function regionStats(seed) {
  return Regions.statsOf(Regions.generate(seed));
}

let regionCell = Regions.regionCell;

let worldSize = Regions.worldSize;

let townSize = Regions.townSize;

let citySize = Regions.citySize;

let natureSize = Regions.natureSize;

let gapMin = Regions.gapMin;

let provinceSize = Regions.provinceSize;

exports.cachedSeed = cachedSeed;
exports.cachedMap = cachedMap;
exports.cachedSitesSeed = cachedSitesSeed;
exports.cachedSites = cachedSites;
exports.generateRegionMap = generateRegionMap;
exports.fullMapOf = fullMapOf;
exports.rectIntersects = rectIntersects;
exports.queryRect = queryRect;
exports.regionAt = regionAt;
exports.regionStats = regionStats;
exports.regionCell = regionCell;
exports.worldSize = worldSize;
exports.townSize = townSize;
exports.citySize = citySize;
exports.natureSize = natureSize;
exports.gapMin = gapMin;
exports.provinceSize = provinceSize;
/* Roads Not a pure module */
