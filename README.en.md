# DestructibleBuilding

**Destructible City Demo (K7)** — a procedural city plus destructible buildings demo built on Three.js. Each building is assembled from K7 parts (walls / lintels / floor slabs / roofs / signs / interior items); stomping or impacting it makes it collapse floor by floor along structural rules, leaving debris and rubble mounds. On the city side, **5-tier building LOD + a custom block-level frustum culler** keeps tens of thousands of buildings inside a 1M-triangle budget. On the character side, a **procedural IK giantess** (no VMD animation at all) walks, jumps, charges and stomps — every motion is solved from bone IK in real time.

> **Live demo**: https://meta3d-local-9gacdhjl439cff76-1302358347.tcloudbaseapp.com/destructible_building/dist/ (single-building LOD switcher: https://meta3d-local-9gacdhjl439cff76-1302358347.tcloudbaseapp.com/destructible_building/dist/lod-switch.html)

> 中文说明：[README.md](README.md)

---

## ✨ Features

- **L3 city**: 32m grid, three styles (bay / sakura / neon), every building generated procedurally from K7 parts.
- **K7 destructible buildings**: procedural parts (walls, lintels, slabs, roofs, signs, interior items), a destruction ledger that drives floor-by-floor collapse, debris landing and rubble mounds.
- **5-tier building LOD**: `k7` / `k7-low` / `k7-lite` / `k7-mini` / `aggregate-box`, switched by focus distance with hysteresis, under a global 1M-triangle budget (960k selection + 40k overhead), demoting the farthest buildings first.
- **Custom block-level frustum culling**: pure-function p-vertex plane tests (no reliance on `frustumCulled`), with a 256m-sector incremental candidate pool.
- **Procedural IK character**: official `MMDLoader` only loads the PMX mesh/skeleton; all motion comes from the `src/ik` procedural rig (idle / walk / stomp / jump / charge / crawl / skill table), with two-leg IK and sole-shape sampling.
- **Stomp destruction + particles**: stomp / jump / charge / spin-grind / triple-stomp / high-kick skills trigger particle effects configured by mods (dust, debris, explosion); hits go into the ledger and drive collapse.
- **Parameter HUD**: style `select`, seed `input[type=number]`, apply-by-URL-reload, plus live parameters of the focused building.
- **Mobile touch**: `?touch=1` joystick + skill buttons (nipplejs).
- **Single context, r159**: one `Scene`, one `WebGLRenderer`, shadows off, single WebGL canvas.

---

## 🚀 Quick start

Requirements: Node.js 18+ (20+ recommended), npm (or yarn/pnpm).

```bash
git clone git@github.com:yyc-git/DestructibleBuilding.git
cd DestructibleBuilding
npm install

npm run build        # webpack production build -> dist/
npm run serve        # static server -> http://127.0.0.1:7105/
# or: npm start (build + serve)
```

Open <http://127.0.0.1:7105/>. First load compiles shaders and loads the MMD model and textures; wait until the status line shows `ready`.

Other scripts:

```bash
npm test             # jest unit tests (node env, 36 suites)
npm run typecheck    # tsc --noEmit
npm run self-check   # generator / destruction / ledger / scenario determinism vs golden
npm run dev          # webpack dev-server (127.0.0.1:7105)
```

---

## 🎮 Controls

| Input | Action |
| --- | --- |
| Left-drag / wheel | Rotate / zoom camera (OrbitControls; focus = orbit.target) |
| `W` `A` `S` `D` / arrows | Move focus (L3 city) |
| `T` or the "IK 技能模式" button | Toggle IK giantess mode |
| `R` / `E` (IK mode) | Stomp |
| `Space` | Jump stomp |
| Hold left mouse button | Charge stomp (release to fire) |
| `G` | Step mode; `G+Shift` drag foot, `G+Ctrl` grind |
| Middle mouse | Skill wheel (heavy stomp / spin grind / triple stomp / high kick / jump stomp) |

The panel also has: style cycle, reset, fast move ×10, walk-hold start/stop, crawl/stand, expressions (neutral / smile / blush).

URL parameters: `?style=bay|sakura|neon`, `?seed=<n>`, `?touch=1` (mobile touch), `?model=xiaye1` (see Assets), `?shot=1` (probe mode: manual `advance()` stepping).

---

## 🧭 Architecture

```
src/
├─ core/        pure TS, no three/DOM imports:
│               levels (level specs), worldCoords, gridCity, style, layout,
│               worldData, regionGenLayer, l3Window, destroyLedger, k7Destroy,
│               k7Impact, v2Destruction, footstep, shoeShape, particleRandom,
│               genBlock, lodPlan (bands/weights/candidate pool/selection/diff), frustumCull, asyncLoadGuard
├─ gen/         self-hosted generator: building parts, facades/signs, destruction state machine,
│               debris/rubble/stamps, materials and batching
├─ region-gen/  ReScript build output for per-building region info (regionKind/regionId)
├─ render/      three layer: k7Layer / k7TileHost / k7Build (multi-tile hosts, kind filtering, batch merging),
│               lodEngine (tier selection / frustum / diagnostics), aggregateLayer (tier4, 12 tris/building),
│               rubbleLayer, hugeView, particleLayer, lowpoly
├─ ik/          procedural IK core (pure functions): leg-ik, gait, stance, arms, skills, slam, crawl,
│               expression, synergy, spring, oracle-tables (walk keyframe tables)
├─ ik-glue/     bind ik to three bones: baixi-rig (bone map + pose solve), rig-map, camera, touch-pad, loop-clock
├─ mmd/         official MMDLoader PMX loading + sole-shape sampling
├─ particle/    particle layer (billboard / debris)
└─ ui/          hud, statsOverlay (4Hz stats overlay)
```

---

## 🪜 LOD design (L3 city)

| tier | representation | radius (hysteresis) | triTarget / building | notes |
| --- | --- | --- | --- | --- |
| 0 | `k7` | 150m (24m) | 10000 | full parts (tier0 host) |
| 1 | `k7-low` | 300m (40m) | 5000 | same host, filtered by part kind / interior item type (no rebuild) |
| 2 | `k7-lite` | 600m (60m) | 2500 | reduced part set |
| 3 | `k7-mini` | 1000m (96m) | 1000 | low-poly silhouette |
| 4 | `aggregate-box` | 3256m (256m) | 12 | single aggregate box |

- Focus = `orbit.target.x/z`; moves ≤ 4m do not recompute. Tier selection runs before frustum culling (culling only changes visibility, never tier or ledger).
- Global budget: 1,000,000 triangles = 960,000 selection + 40,000 overhead; when exceeded, the farthest buildings are demoted first.
- Tiers are decoupled from destruction state: tier0↔tier1 round-trips rebuild nothing and lose no progress; collapsed buildings are handed to the rubble layer.

---

## 🤖 Procedural IK and stomping

- Character: `MMDLoader` loads only the PMX mesh + skeleton; **no VMD / AnimationMixer / CCDIKSolver** (enforced by a source scan and runtime `vmdRequests=0`).
- Two-leg IK: `src/ik/leg-ik.ts` solves hip-knee-ankle; `foot.ts` / `shoeShape.ts` sample the sole shape as the foot constraint; `baixi-rig.ts` writes the solution back into MMD bones (upper body, fingers, expression morphs).
- Skills: `stomp` / `jump` / `charge` / `special 0..4` (heavy stomp / spin grind / triple stomp / high kick / jump stomp); phases and particles are configured in `public/mods/*/mod.json`.
- Stomp hits: `footstep.ts` produces hit events (radius / vertical range / power) → `destroyLedger` records them → K7 parts fail floor by floor → collapse, debris, rubble and particles.

---

## ✅ Verification and probes

All probes live in `scripts/` and share the same discipline: **headless Chrome with a real GPU assertion** (`scripts/chrome-gpu.mjs`: ANGLE/D3D11, throws on software rendering), random ports, no dependency on a fixed server. Run `npm run build` first (scripts reject a `dist/bundle.js` older than `src/`).

| Command | What it verifies |
| --- | --- |
| `node scripts/stats-probe.mjs` | `meta().stats` 8 fields, `meta().lod` 5 tiers, single canvas, `#stats-overlay` 4Hz, `meta()` ≤2ms per call |
| `node scripts/lod-switch-probe.mjs` | single-building 5-tier switching (radii 150/300/600/1000/3256, triangles 8124/4244/1944/752/12) + threshold mutation self-check |
| `node scripts/p0-lodrange-probe.mjs` | LOD tier ranges and structural table across distances (200→3000m) |
| `node scripts/params-probe.mjs` | parameter HUD (4 DOM rows + `__demo.params()` + `?style=&seed=` + control apply + screenshots/pixel diff) |
| `node scripts/p0-leg-ik-probe.mjs` | leg IK world-space residual (walk / idle / scaled) |
| `node scripts/ik-skills-probe.mjs` | all IK skills: PC + touch entry, four skills' hits/particles, DOM/key suppression |
| `node scripts/ik-core-probe.mjs` | parameter injection and phase boundaries (`focus` clamping, L3 height/boundary/speed factor, `advance` convergence) |
| `node scripts/ik-zero-vmd-probe.mjs` | zero-VMD gate: source scan + bundle waiver + runtime `vmdRequests=0` + `mmdInfo` contract |
| `node scripts/mmd-particle-probe.mjs` | MMD + particles: assets 200, `mmdInfo`/`hugeDebug`, particle `instances/alive`, real-GPU screenshots and same-frame pixel diff |
| `node scripts/lodbudget-probe.mjs` | low-poly structural assertions + per-tier built triangles + city-wide weight sampling |
| `node scripts/p0-ik-stomp-perf-probe.mjs` | IK stomp stutter reproduction + CDP profile evidence (p95 / hot spots) |
| `node scripts/chain-k7.mjs --scenario probe --district bay` | Node-side generation/destruction chain self-check (6 scenarios) |
| `node scripts/self-check.mjs` | generator / destruction / ledger / 8 scenarios determinism digests + golden comparison + local asset check |

`npm test` covers 36 jest suites (pure logic, LOD selection, ledger, frustum culling, IK solving, HUD, URL params, …); several suites invoke the probe scripts above.

---

## 📦 Assets and license

- **Code**: MIT (see `LICENSE`).
- **Textures** (`public/*.jpg`, `public/*.webp`, 23 files): demo materials and sign atlases; copyright belongs to their original authors, included for technical demo purposes only.
- **`public/rubble.glb`**: rubble pool model made for this project.
- **`public/mmd/xiaye1/`** (default character) and **`public/mmd/Baixi/`** (`?model=baixi`): MMD community models; copyright belongs to their original authors (see PMX credits / readme), included for technical demo purposes only; open an issue if an author objects and they will be removed immediately. Replace them before any commercial use.
- **Dependencies**: three 0.159.0 (MIT), nipplejs (MIT), `@rescript/runtime` (MIT, used by the `src/region-gen` build output).

---

## ⚠️ Known limitations

- The bone-spring joint table (hair / skirt) is baked from the reference model: the bundled Baixi model only matches part of it, so `meta().ik.spring.enabled = false`; it turns on automatically with a matching model.
- Shadows are off (performance choice); `?shot=1` is a probe-only manual stepping mode, not an interactive mode.

---

## References

- three.js r159: <https://threejs.org/>
- MMDLoader / OrbitControls (three examples)
