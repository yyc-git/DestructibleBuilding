import { makeGenApi, type GenApi } from "./building/api";
import { SAKURA_SIGN_KEYS } from "./building/facadeSakura";
import { l7 } from "./building/signs";
import type { BuildingContext } from "./building/building";
import type { Block, Part } from "./types";

const SIGN_CONTENT_TYPES: ReadonlySet<string> = new Set([
  "shopSigns",
  "jpType",
  "jpBanner",
  "jpScreen",
  "jpRibbon",
  "jpLogo",
  "ncPrint",
  "ncAd",
  "ncTall",
  "maru",
  "kawa",
  "onsen",
  "books",
]);

function hasSignContent(part: Part): boolean {
  return part.items.some((item) => SIGN_CONTENT_TYPES.has(item.b.type));
}

/** Demo-only sign enrichment after vendor-aligned buildBuilding (keeps oracle digests intact). */
export function ensureDemoSigns(ctx: BuildingContext, block: Block, style: number): void {
  // branch-justification: ①part.kind 是 vendor 冻结的字典键字面量（原版 ny/ry/l7 签名板共用同一键），
  //   本函数只做 demo 层后置补内容、不参与 oracle 生成；②kind 无配置字段可替（它是 part 类型枚举）。
  const signParts = block.parts.filter((p) => p.kind === "sign");
  if (signParts.length === 0) return;
  let api: GenApi | null = null;
  const getApi = (): GenApi => (api ??= makeGenApi(ctx));
  if (signParts.some((p) => p.items.length === 0)) {
    l7(getApi(), block, style);
  }
  const variant = block.variant ?? 0;
  const key = SAKURA_SIGN_KEYS[((variant % 4) + 4) % 4];
  for (const part of signParts) {
    if (hasSignContent(part)) continue;
    const side = part.z >= block.z ? 1 : -1;
    getApi().add(
      key,
      0xffffff,
      part.x,
      part.y + 0.1,
      part.z + side * 0.53,
      5.25,
      1,
      0.16,
      part,
      side < 0 ? Math.PI : 0,
    );
  }
}
