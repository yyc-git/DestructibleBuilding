// 招牌构件统计：从 city.parts 里取 kind="sign" 的构件与其 trim 材质颜色。
export interface SignItem {
  b: { type: string };
  c: { getHex: () => number };
}

export interface SignPart {
  kind: string;
  dead?: boolean;
  items?: SignItem[];
}

export interface SignStats {
  signParts: number;
  signColorHex: string;
}

/** 原版 part.kind 里表示「招牌」的取值（vendor 数据口径，非兵种/角色名） */
const SIGN_KINDS = new Set(["sign"]);
/** 招牌颜色取自其 trim 子件 */
const SIGN_COLOR_SOURCE_TYPES = new Set(["trim"]);

export function signStats(parts: readonly SignPart[]): SignStats {
  const signs = parts.filter((part) => SIGN_KINDS.has(part.kind) && !part.dead);
  let hex: number | null = null;
  for (const part of signs) {
    for (const item of part.items ?? []) {
      if (!SIGN_COLOR_SOURCE_TYPES.has(item.b.type)) continue;
      hex = item.c.getHex();
      break;
    }
    if (hex !== null) break;
  }
  return {
    signParts: signs.length,
    signColorHex: hex === null ? "none" : `0x${hex.toString(16).padStart(6, "0")}`,
  };
}
