# DestructibleBuilding

**可破坏城市 Demo（K7）**：一个用 Three.js 写的程序化城市 + 可破坏建筑演示。一栋楼由「墙 / 门楣 / 楼板 / 屋顶 / 招牌 / 内部物件」等 K7 构件拼出来，被踩踏或冲击后按结构规则逐层坍塌，留下碎块与废墟；城市侧用 **5 档 LOD + 自研块级视锥剔除** 把上万栋建筑压进 1M 三角形预算内；角色侧是 **程序化 IK 巨大娘**（不依赖任何 VMD 动画），走、跳、蓄力踩、重踏、旋碾、三连踏都由骨骼 IK 实时解算。

> English README: [README.en.md](README.en.md)

---

## ✨ 特性

- **两级地图**：L3 城市（32m 网格、三种风格：海湾街区 / 樱川 / 霓虹）+ L4 区域地块（256 cells + 16 provinces，ReScript 生成，一次画满）。
- **K7 可破坏建筑**：程序化生成构件（墙/门楣/楼板/屋顶/招牌/内部物件），破坏账本（ledger）驱动逐层坍塌、碎块落地、废墟堆（mound）。
- **5 档建筑 LOD**：`k7` / `k7-low` / `k7-lite` / `k7-mini` / `aggregate-box`，按焦点距离 + 迟滞切换，全局 1M 三角形预算（960k 选档 + 40k 开销），最远优先降档。
- **自研块级视锥剔除**：纯函数 p-vertex 视锥平面测试（不依赖 `frustumCulled`），按 256m sector 增量维护候选池。
- **程序化 IK 角色**：官方 `MMDLoader` 只加载 PMX；动作全部由 `src/ik` 的程序化 rig 驱动（idle / walk / stomp / jump / charge / crawl / 技能表），双腿 IK 解算 + 落脚鞋形采样。
- **踩踏破坏 + 粒子**：踩踏/跳踩/蓄力踩/旋碾/三连踏/高抬腿等技能通过 mods 配置触发粒子（尘云、碎块、爆炸），破坏事件写入账本并驱动建筑坍塌。
- **参数 HUD**：风格 `select`、种子 `input[type=number]`、`应用 URL 参数`（改 URL 重载），并显示当前焦点主楼参数。
- **移动端触控**：`?touch=1` 摇杆 + 技能按钮（nipplejs）。
- **单上下文 r159**：一个 `Scene` + 一个 `WebGLRenderer`，阴影关闭，单 WebGL canvas。

---

## 🚀 快速开始

环境：Node.js 18+（推荐 20+）、npm（或 yarn/pnpm）。

```bash
git clone git@github.com:yyc-git/DestructibleBuilding.git
cd DestructibleBuilding
npm install

npm run build        # webpack 生产构建 → dist/
npm run serve        # 本地静态服务 → http://127.0.0.1:7105/
# 或一步：npm start（构建 + 服务）
```

打开 <http://127.0.0.1:7105/>。首次加载会编译 shader、加载 MMD 模型与贴图，等待左上角状态变为 `ready`。

其它脚本：

```bash
npm test             # jest 单测（node 环境，36 suites）
npm run typecheck    # tsc --noEmit
npm run self-check   # 生成器/破坏/账本/场景确定性自检（golden 对比）
npm run gen:textures # 重新生成 public/ 下的程序化贴图（Python + Pillow）
npm run dev          # webpack dev-server（127.0.0.1:7105）
```

---

## 🎮 操作

| 输入 | 作用 |
| --- | --- |
| 鼠标左键拖拽 / 滚轮 | 旋转 / 缩放相机（OrbitControls，焦点 = orbit.target） |
| `W` `A` `S` `D` / 方向键 | 移动焦点（L3 城市 / L4 区域） |
| `Q` / `E` | 切换 L3 ↔ L4 |
| `T` 或「IK 技能模式」按钮 | 开关 IK 巨大娘模式 |
| `R` / `E`（IK 模式） | 踩踏 |
| `Space` | 跳踩 |
| 鼠标左键按住 | 蓄力踩（松开释放） |
| `G` | 步进模式；`G+Shift` 拖脚，`G+Ctrl` 碾压 |
| 中键 | 技能轮盘（重踏 / 旋碾 / 三连踏 / 高抬腿 / 跳踩） |

面板上还有：缩放（L3/L4）、建筑风格切换、重置、快速移动 ×10、持续行走 / 停止、趴下 / 站起、表情（中性 / 笑 / 害羞）。

URL 参数：`?style=bay|sakura|neon`、`?seed=<n>`、`?touch=1`（移动端触控）、`?model=xiaye1`（见「素材」）、`?shot=1`（探针用：手动 `advance()` 步进模式）。

---

## 🧭 架构

```
src/
├─ core/        纯 TS，不 import three/DOM：
│                levels（L3/L4 规格）、worldCoords、gridCity、style、layout、
│                worldData、regionGenLayer、l3Window、destroyLedger、k7Destroy、
│                k7Impact、v2Destruction、footstep、shoeShape、particleRandom、
│                genBlock、lodPlan（档位/权重/候选池/选档/diff）、frustumCull、asyncLoadGuard
├─ gen/         自研生成器：建筑构件、立面/招牌、破坏状态机、碎块/废墟/痕迹、材质与 batch
├─ region-gen/  L4 区域生成的 ReScript 编译产物（Hash/Noise/Regions/Nature/Roads/Main）
├─ render/      three 层：k7Layer / k7TileHost / k7Build（多 tile host、按 kind 过滤、batch 合并）、
│                lodEngine（选档/视锥/诊断）、aggregateLayer（tier4 12 tris/栋）、
│                regionLayer（L4 全画）、rubbleLayer、hugeView、particleLayer、lowpoly
├─ ik/          程序化 IK 核心（纯函数）：leg-ik、gait、stance、arms、skills、slam、crawl、
│                expression、synergy、spring、oracle-tables（步态关键帧表）
├─ ik-glue/     把 ik 接到 three 骨骼：baixi-rig（骨骼映射 + 姿态求解）、rig-map、camera、touch-pad、loop-clock
├─ mmd/         官方 MMDLoader 加载 PMX + 鞋形采样
├─ particle/    粒子层（billboard / debris）
└─ ui/          hud、statsOverlay（4Hz 统计浮层）
```

---

## 🪜 LOD 设计（L3 城市）

| tier | 表示 | 半径（迟滞） | 单栋 triTarget | 说明 |
| --- | --- | --- | --- | --- |
| 0 | `k7` | 150m（24m） | 10000 | 全量构件（tier0 host） |
| 1 | `k7-low` | 300m（40m） | 5000 | 同 host，按构件 kind / 内部物件类型过滤（切档不重建） |
| 2 | `k7-lite` | 600m（60m） | 2500 | 精简构件集 |
| 3 | `k7-mini` | 1000m（96m） | 1000 | 低模轮廓 |
| 4 | `aggregate-box` | 3256m（256m） | 12 | 单盒聚合 |

- 焦点 = `orbit.target.x/z`，位移 ≤ 4m 不重算；先选档后视锥（视锥只改可见性，不改档位与账本）。
- 全局预算：总三角形 1,000,000 = 选档预算 960,000 + 开销预算 40,000；超出时**最远优先降档**。
- 档位与建筑状态（破坏账本）解耦：tier0↔tier1 往返不重建 block、不丢进度；已塌楼由废墟层接管。

---

## 🤖 程序化 IK 与踩踏

- 角色：`MMDLoader` 只加载 PMX 网格 + 骨骼；**不使用 VMD / AnimationMixer / CCDIKSolver**（源码硬门禁 + 运行期 `vmdRequests=0`）。
- 双腿 IK：`src/ik/leg-ik.ts` 解算髋-膝-踝，`foot.ts`/`shoeShape.ts` 采样鞋底形状作为落脚约束；`baixi-rig.ts` 把解算结果写回 MMD 骨骼（含上半身、手指、表情 morph）。
- 技能：`stomp` / `jump` / `charge`（蓄力踩）/ `special 0..4`（重踏 / 旋碾 / 三连踏 / 高抬腿 / 跳踩）；技能阶段与粒子由 `public/mods/*/mod.json` 配置驱动。
- 踩踏命中：`footstep.ts` 生成命中事件（半径/垂直范围/力度）→ `destroyLedger` 记账 → K7 构件逐层失效 → 坍塌/碎块/废墟 + 粒子。

---

## ✅ 验收与探针

探针脚本都在 `scripts/`，统一走 **headless Chrome + 真 GPU 断言**（`scripts/chrome-gpu.mjs`：ANGLE/D3D11，检测到软件渲染直接报错），随机端口、不依赖固定服务；运行前先 `npm run build`（脚本会校验 `dist/bundle.js` 不旧于 `src/`）。

| 命令 | 验证内容 |
| --- | --- |
| `node scripts/stats-probe.mjs` | `meta().stats` 8 字段、`meta().lod` 5 档、单 canvas、`#stats-overlay` 4Hz、`meta()` 单次 ≤2ms |
| `node scripts/lod-switch-probe.mjs` | 单栋建筑 5 档切换（半径 150/300/600/1000/3256、三角形 8124/4244/1944/752/12）、阈值变异自证 |
| `node scripts/p0-lodrange-probe.mjs` | LOD 档位范围与多距离结构量表（200→3000m） |
| `node scripts/region-layer-probe.mjs` | L4 全画：272 个绘制对象（256 cells + 16 provinces）、12 步恒定 |
| `node scripts/params-probe.mjs` | 参数 HUD（4 行 DOM + `__demo.params()` + `?style=&seed=` + 控件应用 + 截图/像素差） |
| `node scripts/p0-leg-ik-probe.mjs` | 腿部 IK 世界坐标残差（walk / idle / 缩放后均 < 阈值） |
| `node scripts/ik-skills-probe.mjs` | IK 技能全量：PC + 触控入口、四技能命中/粒子、DOM/按键屏蔽 |
| `node scripts/ik-core-probe.mjs` | 参数注入与阶段边界（`focus` 不被夹、L3/L4 高度/边界/步速因子、`advance` 收敛） |
| `node scripts/ik-zero-vmd-probe.mjs` | 零 VMD 门禁：源码扫描 + bundle waiver + 运行期 `vmdRequests=0` + `mmdInfo` 契约 |
| `node scripts/mmd-particle-probe.mjs` | MMD + 粒子：资源 200、`mmdInfo`/`hugeDebug`、触发粒子后 `instances/alive`、真 GPU 截图与同帧像素差 |
| `node scripts/lodbudget-probe.mjs` | 低模实建结构断言 + 逐档实建三角形 + 全城权重采样 |
| `node scripts/p0-ik-stomp-perf-probe.mjs` | IK 踩踏卡顿复现与 CDP profile 取证（p95 / 热点） |
| `node scripts/chain-k7.mjs --scenario probe --district bay` | Node 侧生成/破坏链自检（6 个场景） |
| `node scripts/self-check.mjs` | 生成器 / 破坏 / 账本 / 8 个场景确定性摘要 + golden 对比 + 本地素材校验 |

`npm test` 覆盖 36 个 jest 套件（纯逻辑、LOD 选档、账本、视锥剔除、IK 解算、HUD、URL 参数等），其中多个套件会直接调用上面的探针脚本。

---

## 📦 素材与许可

- **代码**：MIT（见 `LICENSE`）。
- **贴图**（`public/*.jpg` / `public/*.webp`，共 23 张）：全部由 `tools/gen-textures.py` **程序化生成**（固定随机种子，可复现），不含任何第三方图片。运行 `npm run gen:textures` 可重新生成。
- **`public/rubble.glb`**：本项目自研的碎块池模型。
- **`public/mmd/Baixi/`**（`女仆白希安全裤.pmx` + 贴图）：MMD 社区模型，版权归原作者（头：神帝宇 / 身体：TDA / 衣服：NEXON 等 / 安全裤：72ca），**仅作技术演示用途**随仓库分发；如作者有异议请提 issue，会立即移除。商用请自行替换。
- **`?model=xiaye1`**：参考实现里的另一套模型因原作者声明「请勿二配」**未随仓库分发**；如需使用，把自有 PMX 放到 `public/mmd/xiaye1/xiaye1.pmx`（同名目录 + 贴图）即可，其余逻辑不变。
- **依赖**：three 0.159.0（MIT）、nipplejs（MIT）、`@rescript/runtime`（MIT，供 `src/region-gen` 编译产物使用）。

---

## ⚠️ 已知限制

- L4 区域层是纯色三型地块（无子地块 / 道路纹理）。
- 体素建筑插槽预留（`meta().voxelLayer = null`）。
- 骨骼弹簧（头发 / 裙摆）的关节表按参考模型烘焙：默认 Baixi 模型只匹配其中一部分，因此 `meta().ik.spring.enabled = false`；换成匹配的模型后会自动启用。
- 阴影关闭（性能取向）；`?shot=1` 是探针用的手动步进模式，不是交互模式。

---

## 参考

- three.js r159：<https://threejs.org/>
- MMDLoader / OrbitControls（three examples）
