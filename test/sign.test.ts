// bug-files: demos/v3-1-1-demo/src/core/sign.ts
import { signStats } from "../src/core/sign";

describe("sign: 招牌构件与材质颜色", () => {
  test("只统计 sign 构件，取 trim 材质而非 jpType 白色", () => {
    const stats = signStats([
      { kind: "wall", items: [] },
      {
        kind: "sign",
        items: [
          { b: { type: "trim" }, c: { getHex: () => 0x123456 } },
          { b: { type: "jpType" }, c: { getHex: () => 0xffffff } },
        ],
      },
      { kind: "sign", dead: true, items: [] },
    ]);
    expect(stats.signParts).toBe(1);
    expect(stats.signColorHex).toBe("0x123456");
    expect(stats.signColorHex).not.toBe("0xffffff");
    expect(stats.signColorHex).not.toBe("0x000000");
    expect(stats.signColorHex).not.toBe("none");
  });

  test("无存活 sign / 无 trim 时 signParts=0 且颜色 none", () => {
    expect(signStats([])).toEqual({ signParts: 0, signColorHex: "none" });
    expect(signStats([{ kind: "sign", items: [{ b: { type: "jpType" }, c: { getHex: () => 0xffffff } }] }])).toEqual({
      signParts: 1,
      signColorHex: "none",
    });
    expect(signStats([{ kind: "sign", dead: true }]).signParts).toBe(0);
  });
});
