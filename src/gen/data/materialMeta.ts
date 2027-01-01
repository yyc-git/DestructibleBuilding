/**
 * Vendor material metadata table.
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split L1262 (lb constructor mats, lines 23-30 + roof jpg maps),
 *   L1124 Lg (ncTube/ncRing/ncArc color 2.36, ncDrum/ncCorner/ncWire),
 *   L1125 Rg (ncAd/ncPrint/ncTall atlas colors 1.19/1.55),
 *   L1107 kg (nv*), L1082 dg (wyvern/wyvernWing), L1215 qy (n5 prop mats),
 *   L1181 wy (jp* mats), L1145 ey (e5/shoji/maru..books), L90 R7 (interiorArt/lampGlow).
 * License note: class/color metadata extracted from the original bundle for internal
 * alignment verification (D4); replace before public release.
 */

export interface MaterialMeta {
  type: "MeshBasicMaterial" | "MeshLambertMaterial" | "MeshPhongMaterial";
  color: [number, number, number];
}

const WHITE: [number, number, number] = [1000000, 1000000, 1000000];
const BASIC = "MeshBasicMaterial" as const;
const LAMBERT = "MeshLambertMaterial" as const;
const PHONG = "MeshPhongMaterial" as const;

const basicScalar: Record<string, number> = {
  ncTube: 2360000,
  ncRing: 2360000,
  ncArc: 2360000,
  ncAd: 1190000,
  ncPrint: 1550000,
  ncTall: 1190000,
  jpLens: 1730000,
  nvLampLED: 2320000,
  nvRing: 2240000,
};

const basicTypes = new Set([
  "light",
  "interiorArt",
  "lampGlow",
  "shopSigns",
  "maru",
  "kawa",
  "onsen",
  "books",
  "jpLens",
  "jpPlate0",
  "jpPlate1",
  "jpPlate2",
  "jpPlate3",
  "wyvern",
  "wyvernWing",
  "nvLampLED",
  "nvRing",
  "ncTube",
  "ncRing",
  "ncArc",
  "ncAd",
  "ncPrint",
  "ncTall",
]);

const phongTypes = new Set(["glass", "nvGem"]);
const noMaterial = new Set(["jpType", "jpBanner", "jpScreen", "jpRibbon", "jpLogo"]);

export function materialMetaOf(type: string): MaterialMeta | null {
  if (noMaterial.has(type)) return null;
  if (phongTypes.has(type)) return { type: PHONG, color: WHITE };
  if (basicTypes.has(type)) {
    const scalar = basicScalar[type];
    const v = scalar ?? 1000000;
    return { type: BASIC, color: scalar ? [v, v, v] : WHITE };
  }
  return { type: LAMBERT, color: WHITE };
}
