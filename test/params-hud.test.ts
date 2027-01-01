// bug-files: demos/v3-1-1-demo/src/main.ts, demos/v3-1-1-demo/index.html, demos/v3-1-1-demo/src/gen/params.ts, demos/v3-1-1-demo/src/gen/hudParams.ts
// test-change: TASK P1 — 7102 params/HUD 4 行 + __demo.params() + ?style=&seed= 接线断言（端口自 7102 p0-m1-a R3）
import fs from "node:fs";
import path from "node:path";
import { updateParamsHud } from "../src/gen/hudParams";
import {
  formatArenaParams,
  formatPrimaryParams,
  paramsSnapshot,
  type ParamsView,
  type PrimarySpecLike,
} from "../src/gen/params";

const demoRoot = path.resolve(__dirname, "..");

const specBay: PrimarySpecLike = {
  kind: "A",
  floors: 6,
  style: 0,
  variant: 0,
  design: 0,
  partitions: 2,
  furniture: 1,
};
const specSakura: PrimarySpecLike = { ...specBay, style: 3, variant: 1, design: 11 };

function viewOf(district: string, seed: number, spec: PrimarySpecLike | null, blocks = 1): ParamsView {
  return {
    getStyle: () => district,
    getSeed: () => seed,
    getPrimarySpec: () => spec,
    getBlockCount: () => blocks,
  };
}

function extractParamsHud(html: string): string {
  const start = html.search(/<div[^>]*id=["']?params-hud["']?[^>]*>/i);
  if (start < 0) throw new Error("#params-hud container missing from page HTML");
  const rest = html.slice(start);
  const end = rest.search(/<pre[^>]*id=["']?demo-hud["']?/i);
  const hud = end >= 0 ? rest.slice(0, end) : rest;
  if (!/<span/.test(hud)) throw new Error("#params-hud has no snapshot spans");
  return hud;
}

function hudRows(html: string): { label: string; value: string; id: string }[] {
  const hud = extractParamsHud(html);
  const rows: { label: string; value: string; id: string }[] = [];
  const rowRe = /<div[^>]*>\s*<b>([\s\S]*?)<\/b>\s*<span([^>]*)>([\s\S]*?)<\/span>/gi;
  let m: RegExpExecArray | null;
  while ((m = rowRe.exec(hud))) {
    const idMatch = /\bid=["']?([\w-]+)["']?/i.exec(m[2]);
    rows.push({
      label: m[1].replace(/<[^>]+>/g, "").trim(),
      value: m[3].replace(/<[^>]+>/g, "").trim(),
      id: idMatch ? idMatch[1] : "",
    });
  }
  return rows;
}

function nonCommentMainLines(src: string): string[] {
  return src.split(/\r?\n/).filter((line) => {
    const t = line.trim();
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || t.startsWith("import ")) return false;
    return true;
  });
}

describe("demo 参数 HUD 4 行（index.html 结构化契约）", () => {
  const html = fs.readFileSync(path.join(demoRoot, "index.html"), "utf8");

  test("#params-hud 暴露 4 个 param-row + 4 个精确 id + 4 个 data-param", () => {
    const rows = hudRows(html);
    const paramRows = rows.filter(
      (r) =>
        /参数|district|seed|params|种子/i.test(r.label) ||
        /^hud-(district|seed|arena-params|primary-params)$/.test(r.id),
    );
    const dataParams = (html.match(/data-param\s*=/gi) ?? []).length;
    expect(rows.length).toBe(4);
    expect(paramRows.length).toBe(4);
    expect(dataParams).toBe(4);
    for (const id of ["hud-district", "hud-seed", "hud-arena-params", "hud-primary-params"]) {
      expect(rows.map((r) => r.id)).toContain(id);
      expect(html).toMatch(new RegExp(`id=["']?${id}["']?`));
    }
    const text = rows.map((r) => `${r.label}:${r.value}`).join("|");
    expect(text).toMatch(/district|seed|params|参数|种子/i);
  });

  test("并行挂载：保留 #demo-hud，不把参数行塞进 <pre>，不引入 textarea", () => {
    expect(html).toContain('id="params-hud"');
    expect(html).toContain('id="demo-hud"');
    expect(html).not.toMatch(/<textarea/i);
  });

  test("结构化参数控件：select#param-style / input#param-seed[type=number] / button#param-apply", () => {
    expect(html).toMatch(/<select[^>]*id="param-style"/);
    for (const value of ["bay", "sakura", "neon"]) {
      expect(html).toMatch(new RegExp(`<option\\s+value="${value}"`));
    }
    expect(html).toMatch(/<input[^>]*id="param-seed"[^>]*type="number"|<input[^>]*type="number"[^>]*id="param-seed"/);
    expect(html).toMatch(/<button[^>]*id="param-apply"/);
    expect(html).not.toMatch(/<textarea/i);
  });
});

describe("params 纯函数 + updateParamsHud fake DOM", () => {
  test("paramsSnapshot / formatArenaParams / formatPrimaryParams 精确串", () => {
    const bay = paramsSnapshot(viewOf("bay", 1, specBay));
    const sakura = paramsSnapshot(viewOf("sakura", 42, specSakura));
    expect(`${bay.district}/${bay.seed}/${bay.blocks}`).toBe("bay/1/1");
    expect(`${sakura.district}/${sakura.seed}/${sakura.blocks}`).toBe("sakura/42/1");
    expect(formatArenaParams(bay)).not.toBe(formatArenaParams(sakura));
    expect(formatArenaParams(sakura)).toBe("style=3 variant=1 design=11 partitions=2 furniture=1");
    expect(formatPrimaryParams(sakura)).toBe("kind=A floors=6 blocks=1");
    const noPrimary = paramsSnapshot(viewOf("bay", 7, null, 576));
    expect(formatArenaParams(noPrimary)).toBe("-");
    expect(formatPrimaryParams(noPrimary)).toBe("blocks=576");
    expect(noPrimary.primary).toBeNull();
  });

  test("updateParamsHud 写满 4 个 span；缺元素抛 missing HUD element", () => {
    const values: Record<string, string | null> = {};
    const fakeDoc = {
      getElementById(id: string) {
        return {
          get textContent(): string | null {
            return values[id] ?? null;
          },
          set textContent(v: string | null) {
            values[id] = v;
          },
        };
      },
    };
    const snap = updateParamsHud(fakeDoc, viewOf("sakura", 42, specSakura));
    expect(values["hud-district"]).toBe("sakura");
    expect(values["hud-seed"]).toBe("42");
    expect(values["hud-arena-params"]).toBe(formatArenaParams(snap));
    expect(values["hud-primary-params"]).toBe(formatPrimaryParams(snap));
    expect(values["hud-arena-params"]).toBe("style=3 variant=1 design=11 partitions=2 furniture=1");
    expect(values["hud-primary-params"]).toBe("kind=A floors=6 blocks=1");
    expect(() => updateParamsHud({ getElementById: () => null }, viewOf("bay", 1, specBay))).toThrow(
      /missing HUD element #hud-district/,
    );
  });
});

describe("main.ts 接线静态断言：params()/HUD/URL 映射/seed 贯穿", () => {
  const main = fs.readFileSync(path.join(demoRoot, "src", "main.ts"), "utf8");

  test("updateHudDom 调 updateParamsHud(document, paramsView()) / focus 后补刷 HUD", () => {
    const hudFn = main.match(/function updateHudDom\(\): void \{[\s\S]*?\n\}/);
    expect(hudFn).not.toBeNull();
    expect(hudFn![0]).toMatch(/updateParamsHud\(document,\s*paramsView\(\)\)/);
    const focusFn = main.match(/focus: \(x, z, frameBudget = false\) => \{[\s\S]*?\n  \},/);
    expect(focusFn).not.toBeNull();
    expect(focusFn![0]).toContain("updateHudDom();");
  });

  test("__demo.params() 接口与实现存在且绑定 paramsView", () => {
    expect(main).toContain("params(): ParamSnapshot | null;");
    expect(main).toContain("params: () => (ready ? paramsSnapshot(paramsView()) : null),");
    expect(main).toMatch(/function paramsView\(\)[\s\S]*?getPrimarySpec: \(\) => buildingGridSpecAt\(bootSeed/);
    expect(main).toContain("getBlockCount: () => visibleCountInternal()");
  });

  test("?style=&seed=：解析/初始焦点/缺省 LAYOUT_SEED 仅 1 处/所有层用 bootSeed", () => {
    expect(main).toContain('parseStyle(query.get("style"))');
    expect(main).toContain('parseSeed(query.get("seed")) ?? LAYOUT_SEED');
    expect(main).toContain("initialFocusFor(bootSeed, rawStyle)");
    expect(main).toContain("huge.setPosition(bootFocus.x, bootFocus.z)");
    expect(main).toContain("seed: bootSeed,");
    expect(main).toContain("new K7Layer(scene, currentStyle(), bootSeed");
    expect(main).toContain("new K7Layer(scene, currentStyle(), bootSeed");
    expect(main).toContain("destroyLedger, bootSeed)");
    const lines = nonCommentMainLines(main);
    const seedLines = lines.filter((line) => /\bLAYOUT_SEED\b/.test(line));
    expect(seedLines).toHaveLength(1);
    expect(seedLines[0]).toContain('parseSeed(query.get("seed")) ?? LAYOUT_SEED');
  });

  test("LodEngine 数据源接 bootSeed（F1：?seed= 必须贯穿 LOD 源，禁回落默认 seed）", () => {
    expect(main).toContain("new LodEngine(createWorldDataLodSource(getWorldData(bootSeed)))");
    expect(main).not.toMatch(/new LodEngine\(\s*\)/);
    expect(main).toMatch(/import \{[\s\S]*?createWorldDataLodSource[\s\S]*?\} from "\.\/core\/lodPlan"/);
    const k7 = fs.readFileSync(path.join(demoRoot, "src", "render", "k7Layer.ts"), "utf8");
    expect(k7).toContain("LAYOUT_SEED");
    expect(k7).toContain("seed = LAYOUT_SEED,");
    expect(k7).not.toContain("seed = 20261217");
  });

  test("结构化控件接线：onApplyParams -> buildParamsUrl -> location.assign；初始值来自 currentStyle/bootSeed", () => {
    expect(main).toContain("onApplyParams: (style, seed) => {");
    expect(main).toContain("buildParamsUrl(window.location.href, { style, seed })");
    expect(main).toContain("window.location.assign(");
    expect(main).toContain("ui.setParamControls(currentStyle(), bootSeed);");
    const uiSrc = fs.readFileSync(path.join(demoRoot, "src", "ui", "hud.ts"), "utf8");
    expect(uiSrc).toContain('document.getElementById("param-style")');
    expect(uiSrc).toContain('document.getElementById("param-seed")');
    expect(uiSrc).toContain('document.getElementById("param-apply")');
    expect(uiSrc).toContain("setParamControls(style: string, seed: number): void");
  });
});
