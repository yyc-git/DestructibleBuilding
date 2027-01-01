/**
 * Phase 2b minimal online preview entry (bundled by scripts/build-preview.mjs to
 * public/preview.bundle.js, served by scripts/serve-preview.mjs at /preview.html).
 *
 * Uses rewrite gen output (buildBuilding + materials + geometry resolvers) and renders
 * each batch as InstancedMesh with the old demo's three@0.159 renderer path. Keeps the
 * legacy main.ts / render/scene.ts untouched.
 */
// branch-justification: ①预览按 vendor batch type 字面量（leaf/pole/arch/pane、jpType 族、
//   district bay/sakura/neon）分派基础几何与材质回退；②这些是冻结 oracle 的 type 键，
//   配置化会把演示入口与 GEN/GEOM 判据的同一套映射拆成两份。
import {
  Color,
  InstancedMesh,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Material,
} from "three";
import { buildBuilding, createBuildingContext } from "./building/building";
import { createRng } from "./rng";
import type { ArenaParams, Block, District, PartContext } from "./types";
import { createMaterials, patchAllMaterials, Ee } from "./render/materials";
import { createAssetTextures, MAP_TEXTURE_SPECS, NEON_TEXTURE_FILES } from "./render/loader";
import { resolveBatchGeometry } from "./render/resolver";

interface PreviewSpec {
  label: string;
  district: District;
  callDistrict: District;
  x: number;
  z: number;
  floors: number;
  kind: string;
  retail: boolean;
  traditional: boolean;
  style: number;
  variant: number;
  design: number;
  partitions: number;
  furniture: number;
  channel: number;
  back: boolean;
  brand: number;
  address: number;
}

const SPECS: PreviewSpec[] = [
  { label: "bay-signs", district: "bay", callDistrict: "bay", x: -80, z: 16, floors: 4, kind: "", retail: false, traditional: false, style: 0, variant: 1, design: 0, partitions: 2, furniture: 1, channel: 0, back: false, brand: 0, address: 10000001 },
  { label: "bay-retail", district: "bay", callDistrict: "bay", x: -48, z: 16, floors: 3, kind: "r", retail: true, traditional: false, style: 3, variant: 3, design: 4, partitions: 2, furniture: 1, channel: 1, back: false, brand: 9, address: 11888640 },
  { label: "traditional", district: "sakura", callDistrict: "sakura", x: -16, z: 16, floors: 2, kind: "s", retail: false, traditional: true, style: 0, variant: 1, design: 0, partitions: 2, furniture: 0.5, channel: 4, back: true, brand: 6, address: 11684764 },
  { label: "sakura", district: "sakura", callDistrict: "sakura", x: 16, z: 16, floors: 3, kind: "a", retail: false, traditional: false, style: 2, variant: 2, design: 1, partitions: 2, furniture: 0.5, channel: 5, back: true, brand: 10, address: 11691923 },
  { label: "neon-A", district: "neon", callDistrict: "neon", x: 48, z: 16, floors: 4, kind: "A", retail: false, traditional: false, style: 5, variant: 1, design: 13, partitions: 2, furniture: 1, channel: 0, back: true, brand: 11, address: 10281600 },
  { label: "neon-tall", district: "neon", callDistrict: "neon", x: 80, z: 16, floors: 7, kind: "E", retail: false, traditional: false, style: 1, variant: 1, design: 9, partitions: 1, furniture: 1, channel: 3, back: true, brand: 8, address: 10346031 },
  { label: "bay-hd", district: "bay", callDistrict: "bay", x: 112, z: 16, floors: 3, kind: "c", retail: false, traditional: false, style: 4, variant: 3, design: 12, partitions: 2, furniture: 0.5, channel: 2, back: true, brand: 8, address: 11904038 },
];

type MoodName = "day" | "dusk" | "night" | "rain" | "snow";

interface MoodPreset {
  bg: number;
  dusk: number;
  night: number;
  neonCity: number;
  sakuraCity: number;
  weather: [number, number, number, number];
  horizonTint: number;
}

const MOODS: Record<MoodName, MoodPreset> = {
  day: { bg: 0xb9d4ea, dusk: 0, night: 0, neonCity: 0, sakuraCity: 0, weather: [0, 0, 0, 0], horizonTint: 0xffffff },
  dusk: { bg: 0xd8a07a, dusk: 1, night: 0, neonCity: 1, sakuraCity: 1, weather: [0, 0, 0, 0], horizonTint: 0xd8a890 },
  night: { bg: 0x101724, dusk: 0, night: 1, neonCity: 1, sakuraCity: 1, weather: [0, 0, 0, 0], horizonTint: 0x28344c },
  rain: { bg: 0x7e8b99, dusk: 0.3, night: 0.2, neonCity: 1, sakuraCity: 1, weather: [0.9, 0.9, 0.9, 0], horizonTint: 0xaebccb },
  snow: { bg: 0xc9d3dc, dusk: 0, night: 0, neonCity: 0, sakuraCity: 1, weather: [0.7, 0.6, 0, 0.9], horizonTint: 0xd8dde6 },
};

function buildPreviewBlock(spec: PreviewSpec, shared: PartContext): Block {
  const block: Block = {
    x: spec.x,
    z: spec.z,
    floors: spec.floors,
    kind: spec.kind,
    retail: spec.retail,
    traditional: spec.traditional,
    style: spec.style,
    variant: spec.variant,
    design: spec.design,
    __worldStyle: spec.style,
    __worldVariant: spec.variant,
    __worldDesign: spec.design,
    outer: false,
    park: false,
    lamps: [],
    parts: [],
    layers: Array.from({ length: spec.floors + 1 }, () => []),
    failed: Number.POSITIVE_INFINITY,
    lost: 0,
    channel: spec.channel,
    back: spec.back,
    brand: spec.brand,
    address: spec.address,
  };
  const ctx = createBuildingContext(spec.callDistrict, createRng(3299), {
    span: shared.span,
    parts: shared.parts,
    batches: shared.batches,
  });
  const params: ArenaParams = {
    partitions: spec.partitions,
    furniture: spec.furniture,
    style: spec.style,
    variant: spec.variant,
    design: spec.design,
  };
  const g = globalThis as { __ARENA_PARAMS__?: ArenaParams };
  const saved = g.__ARENA_PARAMS__;
  g.__ARENA_PARAMS__ = params;
  try {
    buildBuilding(ctx, block);
  } finally {
    if (saved === undefined) delete g.__ARENA_PARAMS__;
    else g.__ARENA_PARAMS__ = saved;
  }
  return block;
}

function main(): void {
  const canvas = document.getElementById("scene") as HTMLCanvasElement | null;
  if (!canvas) throw new Error("preview.ts: #scene canvas missing");
  const shaderErrors: string[] = [];
  (globalThis as { __SHADER_ERRORS__?: string[] }).__SHADER_ERRORS__ = shaderErrors;
  const origError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const msg = args.map((a) => String(a)).join(" ");
    if (/shader|WebGLProgram|GLSL|fragment|vertex/i.test(msg)) shaderErrors.push(msg);
    origError(...args);
  };

  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.debug.checkShaderErrors = true;
  const debug = renderer.debug as unknown as {
    onShaderError?: (gl: WebGLRenderingContext, program: WebGLProgram, vs: WebGLShader, fs: WebGLShader) => void;
  };
  debug.onShaderError = (gl, program, vs, fs) => {
    const log = [
      gl.getProgramInfoLog(program) ?? "",
      gl.getShaderInfoLog(vs) ?? "",
      gl.getShaderInfoLog(fs) ?? "",
    ].join(" | ");
    shaderErrors.push(log);
    origError("[preview] shader error:", log);
  };

  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 1, 0.1, 1200);
  const target = new Vector3(16, 9, 16);
  let theta = 0.18;
  let phi = 1.12;
  let radius = 146;
  const updateCamera = (): void => {
    camera.position.set(
      target.x + radius * Math.sin(phi) * Math.sin(theta),
      target.y + radius * Math.cos(phi),
      target.z + radius * Math.sin(phi) * Math.cos(theta),
    );
    camera.lookAt(target);
  };
  updateCamera();

  const resize = (): void => {
    const w = Math.max(1, canvas.clientWidth || globalThis.innerWidth || 1280);
    const h = Math.max(1, canvas.clientHeight || globalThis.innerHeight || 800);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  globalThis.addEventListener("resize", resize);

  // --- build blocks (shared context like one vendor city) ---
  const shared: PartContext = { parts: [], batches: {}, span: 512, large: false };
  const blocks = SPECS.map((spec) => buildPreviewBlock(spec, shared));

  // --- materials + textures ---
  const textures = createAssetTextures("/public/");
  const mats = createMaterials(textures);
  patchAllMaterials(mats);

  // --- meshes ---
  const renderOrderByType: Record<string, number> = { glass: 3, pane: 2 };
  const usedMaterials = new Set<Material>();
  let meshCount = 0;
  let instanceCount = 0;
  let skippedBatches = 0;
  for (const batch of Object.values(shared.batches)) {
    const items = batch.items;
    if (!items.length) continue;
    const type = batch.type;
    const geometry = resolveBatchGeometry(type, batch).geometry;
    const material = mats[type] as Material | undefined;
    if (!material) {
      skippedBatches += 1;
      continue;
    }
    const mesh = new InstancedMesh(geometry, material, items.length);
    mesh.name = type;
    mesh.frustumCulled = false;
    const ro = renderOrderByType[type];
    if (ro !== undefined) mesh.renderOrder = ro;
    for (let i = 0; i < items.length; i += 1) {
      mesh.setMatrixAt(i, items[i].m);
      mesh.setColorAt(i, items[i].c);
    }
    mesh.count = items.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
    usedMaterials.add(material);
    meshCount += 1;
    instanceCount += items.length;
  }

  // --- mood uniforms / UI ---
  const applyMood = (mood: MoodName): void => {
    const m = MOODS[mood] ?? MOODS.day;
    (Ee.dusk as { value: number }).value = m.dusk;
    (Ee.night as { value: number }).value = m.night;
    (Ee.neonCity as { value: number }).value = m.neonCity;
    (Ee.sakuraCity as { value: number }).value = m.sakuraCity;
    const weather = Ee.weather as { value: { set(x: number, y: number, z: number, w: number): void } };
    weather.value.set(m.weather[0], m.weather[1], m.weather[2], m.weather[3]);
    (Ee.horizonTint as { value: Color }).value.setHex(m.horizonTint);
    scene.background = new Color(m.bg);
    const label = document.getElementById("mood");
    if (label) label.textContent = mood;
    Array.from(document.querySelectorAll<HTMLButtonElement>("[data-mood]")).forEach((b) => {
      b.classList.toggle("active", b.dataset.mood === mood);
    });
  };

  const query = new URLSearchParams(globalThis.location?.search ?? "");
  const initialMood = (query.get("mood") as MoodName) || "day";
  applyMood(initialMood in MOODS ? initialMood : "day");
  Array.from(document.querySelectorAll<HTMLButtonElement>("[data-mood]")).forEach((b) => {
    b.addEventListener("click", () => applyMood((b.dataset.mood as MoodName) ?? "day"));
  });

  // --- minimal orbit (drag rotate / wheel zoom) ---
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    theta -= (e.clientX - lastX) * 0.005;
    phi = Math.min(1.52, Math.max(0.18, phi - (e.clientY - lastY) * 0.004));
    lastX = e.clientX;
    lastY = e.clientY;
    updateCamera();
  });
  canvas.addEventListener("pointerup", (e) => {
    dragging = false;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {}
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      radius = Math.min(340, Math.max(26, radius * (1 + Math.sign(e.deltaY) * 0.08)));
      updateCamera();
    },
    { passive: false },
  );

  // --- HUD ---
  const setText = (id: string, text: string): void => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText("stat-blocks", String(blocks.length));
  setText("stat-batches", String(meshCount));
  setText("stat-instances", String(instanceCount));
  setText("stat-materials", String(usedMaterials.size));
  setText("stat-parts", String(shared.parts.length));
  const blockList = document.getElementById("block-list");
  if (blockList) blockList.textContent = SPECS.map((s) => s.label).join(" / ");

  // --- render loop ---
  let frames = 0;
  const render = (): void => {
    renderer.render(scene, camera);
    frames += 1;
    if (frames === 1) {
      const g = globalThis as {
        __PREVIEW__?: Record<string, unknown>;
        __PREVIEW_READY__?: boolean;
      };
      g.__PREVIEW__ = {
        ready: true,
        mood: initialMood,
        blocks: blocks.length,
        batches: meshCount,
        instances: instanceCount,
        materials: usedMaterials.size,
        skippedBatches,
        shaderErrors,
        parts: shared.parts.length,
        renderer: renderer.getContext().getParameter(renderer.getContext().RENDERER) as string,
        setMood: (m: MoodName) => applyMood(m),
        info: () => ({
          programs: renderer.info.programs?.length ?? 0,
          textures: renderer.info.memory.textures,
          geometries: renderer.info.memory.geometries,
          calls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
        }),
        textureProbe: () => ({
          mapsLoaded: MAP_TEXTURE_SPECS.filter(
            (s) => ((textures.map(s.name)?.image as { width?: number } | undefined)?.width ?? 0) > 0,
          ).length,
          mapsTotal: MAP_TEXTURE_SPECS.length,
          ashLoaded: ((textures.ash?.image as { width?: number } | undefined)?.width ?? 0) > 0,
          neonLoaded: (Object.keys(NEON_TEXTURE_FILES) as (keyof typeof NEON_TEXTURE_FILES)[]).filter(
            (k) => ((textures.neon[k]?.image as { width?: number } | undefined)?.width ?? 0) > 0,
          ).length,
          neonTotal: Object.keys(NEON_TEXTURE_FILES).length,
        }),
        sample: () => {
          renderer.render(scene, camera);
          const gl = renderer.getContext();
          const w = gl.drawingBufferWidth;
          const h = gl.drawingBufferHeight;
          const px = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
          const bg = px[0] * 65536 + px[1] * 256 + px[2];
          let nonBg = 0;
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          const total = w * h;
          for (let i = 0; i < px.length; i += 4) {
            const key = px[i] * 65536 + px[i + 1] * 256 + px[i + 2];
            if (Math.abs(px[i] - (bg >> 16)) + Math.abs(px[i + 1] - ((bg >> 8) & 255)) + Math.abs(px[i + 2] - (bg & 255)) > 24) {
              nonBg += 1;
            }
            sumR += px[i];
            sumG += px[i + 1];
            sumB += px[i + 2];
          }
          return {
            width: w,
            height: h,
            total,
            nonBg,
            nonBgRatio: nonBg / total,
            mean: [sumR / total / 255, sumG / total / 255, sumB / total / 255],
          };
        },
      };
      g.__PREVIEW_READY__ = true;
      setText("stat-shaders", String(shaderErrors.length));
    }
    globalThis.requestAnimationFrame(render);
  };
  globalThis.requestAnimationFrame(render);
}

// re-exported for tests / docs
export const PREVIEW_SPECS = SPECS;
export const PREVIEW_MOODS = MOODS;
export type { PreviewSpec, MoodName };
export { buildPreviewBlock };

if (typeof document !== "undefined" && document.getElementById("scene")) {
  main();
}
