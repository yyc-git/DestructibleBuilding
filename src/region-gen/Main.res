type fullMap = {
  sites: array<RegionTypes.regionSite>,
  roads: array<RegionTypes.roadTile>,
  forestTrees: array<RegionTypes.forestTree>,
}

let cachedSeed = ref(-1)
let cachedMap: ref<option<fullMap>> = ref(None)

let cachedSitesSeed = ref(-1)
let cachedSites: ref<option<array<RegionTypes.regionSite>>> = ref(None)

let generateRegionMap = (seed, worldSize) => {
  let _ = worldSize
  switch cachedSites.contents {
  | Some(sites) if cachedSitesSeed.contents == seed => sites
  | _ => {
      let sites = Regions.generate(seed)
      cachedSitesSeed := seed
      cachedSites := Some(sites)
      sites
    }
  }
}

let fullMapOf = (seed, worldSize) => {
  let _ = worldSize
  switch cachedMap.contents {
  | Some(m) if cachedSeed.contents == seed => m
  | _ => {
      let sites = generateRegionMap(seed, worldSize)
      let roads = Roads.generate(seed, sites)
      let treeList: ref<list<RegionTypes.forestTree>> = ref(list{})
      sites->Array.forEach(site =>
        if site.RegionTypes.kind == Regions.kindNature {
          let trees = Nature.treesOfSite(site)
          trees->Array.forEach(t => treeList := list{t, ...treeList.contents})
        }
      )
      let forestTrees = Belt.List.toArray(List.reverse(treeList.contents))
      let m = {sites, roads, forestTrees}
      cachedSeed := seed
      cachedMap := Some(m)
      m
    }
  }
}

let rectIntersects = (r: RegionTypes.regionSite, minX, minZ, maxX, maxZ) =>
  r.minX <= maxX && r.maxX >= minX && r.minZ <= maxZ && r.maxZ >= minZ

let queryRect = (seed, worldSize, minX, minZ, maxX, maxZ) => {
  let full = fullMapOf(seed, worldSize)
  let regions =
    full.sites->Array.filter(r => rectIntersects(r, minX, minZ, maxX, maxZ))
  let inRect = (x, z) => x >= minX && x <= maxX && z >= minZ && z <= maxZ
  let roads = full.roads->Array.filter(t => inRect(t.RegionTypes.x, t.z))
  let forestTrees =
    full.forestTrees->Array.filter(t => inRect(t.RegionTypes.x, t.z))
  {RegionTypes.regions, roads, forestTrees}
}

let regionAt = (seed, worldSize, x, z) => {
  let _ = worldSize
  Some(Regions.siteAtPoint(seed, x, z))
}

let regionStats = seed => {
  let sites = Regions.generate(seed)
  Regions.statsOf(sites)
}

let regionCell = Regions.regionCell
let worldSize = Regions.worldSize
let townSize = Regions.townSize
let citySize = Regions.citySize
let natureSize = Regions.natureSize
let gapMin = Regions.gapMin
let provinceSize = Regions.provinceSize
