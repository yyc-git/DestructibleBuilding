/**
 * Texture asset loader (vendor `Db`/`Ds`/`tc` 载入清单).
 *
 * 口径来源：v311 冻结快照（自研移植；回归基线见 test/fixtures/self-check.golden.json）
 *   split L1255 `Ds(name, repeatX=1, repeatY=1)` (`./name.jpg`, SRGB, repeat, anisotropy 4),
 *   L1262 lb constructor maps (loft/seaview/paving/stone/brick/gravel/tower/apt/avenue +
 *   zinc/clay/tile/stucco/redbrick/concrete/membrane), L1125 `Rg` neon webp
 *   (`neon-screens/type/tall.webp`), L1678 `z4 = tc("./ash.jpg")` (destruction stamp).
 *   raw L1157 `Uy`: `tokyo-type/banners/screens.webp` (optional, restored for demo; split stripped `Uy`).
 *
 * License note: asset filenames/table from the original bundle for internal alignment
 * verification (D4). Assets copied from the original demo/public; replace before public release.
 */
// branch-justification: ①文件名/清单字面量（*.jpg、neon-*.webp、tokyo-*.webp）是 vendor `Ds`/`Rg`/`Uy`
//   的冻结资产契约；②配置化会让 oracle 资产清单与对拍判据失去锚点。
import { SRGBColorSpace, TextureLoader, type Texture } from "three";

export interface MapTextureSpec {
  name: string;
  repeatX: number;
  repeatY: number;
}

/** 16 jpg material maps in vendor `Ds` order (9 `Ds` maps + 7 roof/stone maps). */
export const MAP_TEXTURE_SPECS: readonly MapTextureSpec[] = [
  { name: "loft", repeatX: 2, repeatY: 4 },
  { name: "seaview", repeatX: 2, repeatY: 4 },
  { name: "paving", repeatX: 4, repeatY: 4 },
  { name: "stone", repeatX: 1, repeatY: 1 },
  { name: "brick", repeatX: 1, repeatY: 1 },
  { name: "gravel", repeatX: 1, repeatY: 1 },
  { name: "tower", repeatX: 2, repeatY: 4 },
  { name: "apt", repeatX: 2, repeatY: 3 },
  { name: "avenue", repeatX: 1, repeatY: 1 },
  { name: "zinc", repeatX: 1, repeatY: 1 },
  { name: "clay", repeatX: 1, repeatY: 1 },
  { name: "tile", repeatX: 1, repeatY: 1 },
  { name: "stucco", repeatX: 1, repeatY: 1 },
  { name: "redbrick", repeatX: 1, repeatY: 1 },
  { name: "concrete", repeatX: 1, repeatY: 1 },
  { name: "membrane", repeatX: 1, repeatY: 1 },
];

/** 1 extra jpg (`ash.jpg`) used by the destruction stamp (Phase 3). */
export const ASH_TEXTURE_FILE = "ash.jpg";

/** 3 neon webp atlas files (`Rg`); tokyo jp atlas is restored separately from raw `Uy`. */
export const NEON_TEXTURE_FILES = {
  ncAd: "neon-screens.webp",
  ncPrint: "neon-type.webp",
  ncTall: "neon-tall.webp",
} as const;

export type NeonTextureKey = keyof typeof NEON_TEXTURE_FILES;

/** 3 tokyo webp atlas files (raw `Uy`): restored for the demo; the split stripped `Uy`. */
export const JP_ATLAS_TEXTURE_FILES = {
  jpType: "tokyo-type.webp",
  jpBanner: "tokyo-banners.webp",
  jpScreen: "tokyo-screens.webp",
} as const;

export type JpAtlasTextureKey = keyof typeof JP_ATLAS_TEXTURE_FILES;

/** Vendor `Db` texture manifest: 16+1 jpg + 3 neon webp (20 files). */
export const Db = {
  maps: MAP_TEXTURE_SPECS.map((s) => s.name + ".jpg"),
  effect: [ASH_TEXTURE_FILE],
  neon: Object.values(NEON_TEXTURE_FILES),
  total: MAP_TEXTURE_SPECS.length + 1 + Object.keys(NEON_TEXTURE_FILES).length,
} as const;

/** Flat list of the 23 texture files to ship under the demo public dir. */
export const ASSET_TEXTURE_FILES: readonly string[] = [
  ...Db.maps,
  ...Db.effect,
  ...Db.neon,
  ...Object.values(JP_ATLAS_TEXTURE_FILES),
];

export interface AssetTextures {
  map(name: string, repeatX?: number, repeatY?: number): Texture | undefined;
  ash?: Texture;
  neon: Partial<Record<NeonTextureKey, Texture>>;
  jp?: Partial<Record<JpAtlasTextureKey, Texture>>;
}

/** Load the 23 textures with `THREE.TextureLoader` (browser/preview). */
export function createAssetTextures(basePath = "./", loader: TextureLoader = new TextureLoader()): AssetTextures {
  const url = (file: string) => basePath + file;
  const textures = new Map<string, Texture>();
  const load = (file: string): Texture | undefined => {
    if (typeof document === "undefined") return undefined;
    let texture = textures.get(file);
    if (!texture) {
      texture = loader.load(url(file));
      textures.set(file, texture);
    }
    return texture;
  };
  const map = (name: string, repeatX?: number, repeatY?: number): Texture | undefined => {
    const texture = load(name + ".jpg");
    if (!texture) return undefined;
    const spec = MAP_TEXTURE_SPECS.find((s) => s.name === name);
    const rx = repeatX ?? spec?.repeatX ?? 1;
    const ry = repeatY ?? spec?.repeatY ?? 1;
    texture.userData.repeat = [rx, ry];
    return texture;
  };
  const ash = load(ASH_TEXTURE_FILE);
  if (ash) {
    ash.colorSpace = SRGBColorSpace;
    ash.anisotropy = 4;
  }
  const neon: Partial<Record<NeonTextureKey, Texture>> = {};
  for (const key of Object.keys(NEON_TEXTURE_FILES) as NeonTextureKey[]) {
    const texture = load(NEON_TEXTURE_FILES[key]);
    if (texture) {
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      neon[key] = texture;
    }
  }
  const jp: Partial<Record<JpAtlasTextureKey, Texture>> = {};
  for (const key of Object.keys(JP_ATLAS_TEXTURE_FILES) as JpAtlasTextureKey[]) {
    const texture = load(JP_ATLAS_TEXTURE_FILES[key]);
    if (texture) {
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      jp[key] = texture;
    }
  }
  return { map, ash, neon, jp };
}
