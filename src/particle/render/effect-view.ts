import * as THREE from "three";
import type { CompiledEffect } from "../core/kinds";
import { INTERNAL_RECIPE } from "../core/kinds";
import type { EffectRuntime } from "../core/effect-runtime";

export interface EffectView {
  object: THREE.Object3D;
  sync(runtime: EffectRuntime): void;
  dispose(): void;
}

export interface TextureProvider {
  get(name: string): THREE.Texture;
}

function toBlending(blend: CompiledEffect["blend"]): THREE.Blending {
  switch (blend) {
    case "normal":
      return THREE.NormalBlending;
    case "additive":
      return THREE.AdditiveBlending;
    case "none":
      return THREE.NoBlending;
    default:
      return THREE.NoBlending;
  }
}

const QUAD_POS = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
const QUAD_UV = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
const QUAD_INDEX = [0, 1, 2, 0, 2, 3];

const BILLBOARD_VERT = `
attribute vec3 aOffset;
attribute vec4 aColor;
attribute float aSize;
attribute float aRot;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
  float c = cos(aRot);
  float s = sin(aRot);
  vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * aSize;
  mv.xy += p;
  gl_Position = projectionMatrix * mv;
  vUv = uv;
  vColor = aColor;
}
`;

const STREAK_VERT = `
attribute vec3 aOffset;
attribute vec3 aDir;
attribute float aLength;
attribute float aSize;
attribute vec4 aColor;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
  vec3 vd = (modelViewMatrix * vec4(aDir, 0.0)).xyz;
  vec2 d = vd.xy;
  float dl = length(d);
  d = dl > 1e-4 ? d / dl : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);
  mv.xy += d * ((position.y - 0.5) * aLength) + n * (position.x * aSize);
  gl_Position = projectionMatrix * mv;
  vUv = uv;
  vColor = aColor;
}
`;

const FRAG = `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vec4 tex = texture2D(uMap, vUv);
  gl_FragColor = vec4(vColor.rgb, vColor.a) * tex;
}
`;

abstract class BaseQuadView implements EffectView {
  readonly object: THREE.Mesh;
  protected readonly geometry: THREE.InstancedBufferGeometry;
  protected readonly material: THREE.ShaderMaterial;
  protected readonly capacity: number;
  protected readonly aOffset: THREE.InstancedBufferAttribute;
  protected readonly aColor: THREE.InstancedBufferAttribute;
  protected readonly aSize: THREE.InstancedBufferAttribute;
  protected readonly scene: THREE.Scene;

  constructor(
    capacity: number,
    texture: THREE.Texture,
    blending: THREE.Blending,
    renderOrder: number,
    scene: THREE.Scene,
  ) {
    this.capacity = capacity;
    this.scene = scene;
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.setAttribute("position", new THREE.BufferAttribute(QUAD_POS, 3));
    this.geometry.setAttribute("uv", new THREE.BufferAttribute(QUAD_UV, 2));
    this.geometry.setIndex(QUAD_INDEX);
    this.geometry.instanceCount = 0;
    this.aOffset = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.aSize = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.aOffset.setUsage(THREE.DynamicDrawUsage);
    this.aColor.setUsage(THREE.DynamicDrawUsage);
    this.aSize.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("aOffset", this.aOffset);
    this.geometry.setAttribute("aColor", this.aColor);
    this.geometry.setAttribute("aSize", this.aSize);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: texture } },
      vertexShader: this.vertexShader(),
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending,
    });
    this.object = new THREE.Mesh(this.geometry, this.material);
    this.object.frustumCulled = false;
    this.object.renderOrder = renderOrder;
    scene.add(this.object);
  }

  protected abstract vertexShader(): string;

  abstract sync(runtime: EffectRuntime): void;

  dispose(): void {
    this.scene.remove(this.object);
    this.geometry.dispose();
    this.material.dispose();
  }
}

class BillboardView extends BaseQuadView {
  private readonly aRot: THREE.InstancedBufferAttribute;

  constructor(capacity: number, texture: THREE.Texture, blend: CompiledEffect["blend"], scene: THREE.Scene) {
    super(capacity, texture, toBlending(blend), 1, scene);
    this.aRot = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.aRot.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("aRot", this.aRot);
  }

  protected vertexShader(): string {
    return BILLBOARD_VERT;
  }

  sync(runtime: EffectRuntime): void {
    const n = runtime.aliveCount;
    const off = this.aOffset.array as Float32Array;
    const col = this.aColor.array as Float32Array;
    const sz = this.aSize.array as Float32Array;
    const rot = this.aRot.array as Float32Array;
    for (let i = 0; i < n; i++) {
      off[i * 3] = runtime.posX[i];
      off[i * 3 + 1] = runtime.posY[i];
      off[i * 3 + 2] = runtime.posZ[i];
      col[i * 4] = runtime.r[i];
      col[i * 4 + 1] = runtime.g[i];
      col[i * 4 + 2] = runtime.b[i];
      col[i * 4 + 3] = runtime.a[i];
      sz[i] = runtime.size[i];
      rot[i] = runtime.rot[i];
    }
    this.geometry.instanceCount = n;
    this.aOffset.needsUpdate = true;
    this.aColor.needsUpdate = true;
    this.aSize.needsUpdate = true;
    this.aRot.needsUpdate = true;
  }
}

class StreakView extends BaseQuadView {
  private readonly aDir: THREE.InstancedBufferAttribute;
  private readonly aLength: THREE.InstancedBufferAttribute;

  constructor(capacity: number, texture: THREE.Texture, blend: CompiledEffect["blend"], scene: THREE.Scene) {
    super(capacity, texture, toBlending(blend), 2, scene);
    this.aDir = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.aLength = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.aDir.setUsage(THREE.DynamicDrawUsage);
    this.aLength.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("aDir", this.aDir);
    this.geometry.setAttribute("aLength", this.aLength);
  }

  protected vertexShader(): string {
    return STREAK_VERT;
  }

  sync(runtime: EffectRuntime): void {
    const n = runtime.aliveCount;
    const off = this.aOffset.array as Float32Array;
    const col = this.aColor.array as Float32Array;
    const sz = this.aSize.array as Float32Array;
    const dir = this.aDir.array as Float32Array;
    const len = this.aLength.array as Float32Array;
    for (let i = 0; i < n; i++) {
      off[i * 3] = runtime.posX[i];
      off[i * 3 + 1] = runtime.posY[i];
      off[i * 3 + 2] = runtime.posZ[i];
      const vx = runtime.velX[i];
      const vy = runtime.velY[i];
      const vz = runtime.velZ[i];
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (speed > 1e-4) {
        dir[i * 3] = vx / speed;
        dir[i * 3 + 1] = vy / speed;
        dir[i * 3 + 2] = vz / speed;
      } else {
        dir[i * 3] = 0;
        dir[i * 3 + 1] = 1;
        dir[i * 3 + 2] = 0;
      }
      const streak = INTERNAL_RECIPE.spark;
      let length = speed * streak.lengthScale;
      if (length < streak.minLength) length = streak.minLength;
      if (length > streak.maxLength) length = streak.maxLength;
      len[i] = length;
      sz[i] = runtime.size[i];
      col[i * 4] = runtime.r[i];
      col[i * 4 + 1] = runtime.g[i];
      col[i * 4 + 2] = runtime.b[i];
      col[i * 4 + 3] = runtime.a[i];
    }
    this.geometry.instanceCount = n;
    this.aOffset.needsUpdate = true;
    this.aColor.needsUpdate = true;
    this.aSize.needsUpdate = true;
    this.aDir.needsUpdate = true;
    this.aLength.needsUpdate = true;
  }
}

class MeshView implements EffectView {
  readonly object: THREE.InstancedMesh;
  private readonly scene: THREE.Scene;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scaleVec = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly color = new THREE.Color();

  constructor(compiled: CompiledEffect, capacity: number, scene: THREE.Scene) {
    this.scene = scene;
    this.geometry =
      compiled.geometry === "tetrahedron"
        ? new THREE.TetrahedronGeometry(0.5)
        : new THREE.BoxGeometry(1, 1, 1);
    // 用无光照 MeshBasicMaterial + instanceColor，避免 vendor/newer three 混用下 Lambert 呈黑块
    this.material = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.object = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    // vendor 内嵌 three 的 instancingMorph 判定为 `object.morphTexture !== null`；0.159 无该字段会误触发
    (this.object as unknown as { morphTexture: unknown }).morphTexture = null;
    this.object.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.object.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.object.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.object.frustumCulled = false;
    this.object.count = 0;
    scene.add(this.object);
  }

  sync(runtime: EffectRuntime): void {
    const n = runtime.aliveCount;
    for (let i = 0; i < n; i++) {
      this.pos.set(runtime.posX[i], runtime.posY[i], runtime.posZ[i]);
      const s = runtime.size[i];
      this.scaleVec.set(s, s, s);
      const seed = runtime.seed[i];
      const axisPick = seed % 3;
      if (axisPick === 0) this.axis.set(1, 0, 0);
      else if (axisPick === 1) this.axis.set(0, 1, 0);
      else this.axis.set(0, 0, 1);
      const sign = ((seed >>> 2) & 1) === 1 ? -1 : 1;
      this.quat.setFromAxisAngle(this.axis, runtime.rot[i] * sign);
      this.matrix.compose(this.pos, this.quat, this.scaleVec);
      this.object.setMatrixAt(i, this.matrix);
      this.color.setRGB(runtime.r[i], runtime.g[i], runtime.b[i]);
      this.object.setColorAt(i, this.color);
    }
    this.object.count = n;
    this.object.instanceMatrix.needsUpdate = true;
    if (this.object.instanceColor) this.object.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.object);
    this.object.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

export function createEffectView(
  compiled: CompiledEffect,
  runtime: EffectRuntime,
  textures: TextureProvider,
  scene: THREE.Scene,
): EffectView {
  const capacity = runtime.capacity;
  switch (compiled.rendererType) {
    case "billboard": {
      if (!compiled.texture) throw new Error("billboard view requires texture");
      return new BillboardView(capacity, textures.get(compiled.texture), compiled.blend, scene);
    }
    case "streak": {
      if (!compiled.texture) throw new Error("streak view requires texture");
      return new StreakView(capacity, textures.get(compiled.texture), compiled.blend, scene);
    }
    case "mesh":
      return new MeshView(compiled, capacity, scene);
    default:
      throw new Error(`unsupported renderer: ${String(compiled.rendererType)}`);
  }
}
