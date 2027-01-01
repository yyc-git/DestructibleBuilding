import type { CompiledEffect } from "./kinds";
import { INTERNAL_RECIPE } from "./kinds";
import { evalScalarCurve } from "./curve";
import { deriveParticleSeed, mulberry32 } from "./rng";
import type { EffectParams } from "./schema";

export interface TriggerOptions {
  origin?: [number, number, number];
  yaw?: number;
  seed?: number;
  paramsOverride?: Record<string, unknown>;
}

export interface Snapshot {
  hash: string;
  aliveCount: number;
  totalSpawned: number;
  dropped: number;
  posX: Float32Array;
  posY: Float32Array;
  posZ: Float32Array;
  velX: Float32Array;
  velY: Float32Array;
  velZ: Float32Array;
  age: Float32Array;
  life: Float32Array;
  rot: Float32Array;
  spin: Float32Array;
  size: Float32Array;
  size0: Float32Array;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  a: Float32Array;
  seed: Uint32Array;
}

function mixRange(min: number, max: number, u: number): number {
  return min + (max - min) * u;
}

function lerp(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

function fnvByte(h: number, byte: number): number {
  return Math.imul(h ^ (byte & 0xff), 16777619) >>> 0;
}

export class EffectRuntime {
  readonly compiled: CompiledEffect;
  readonly capacity: number;

  readonly posX: Float32Array;
  readonly posY: Float32Array;
  readonly posZ: Float32Array;
  readonly velX: Float32Array;
  readonly velY: Float32Array;
  readonly velZ: Float32Array;
  readonly age: Float32Array;
  readonly life: Float32Array;
  readonly rot: Float32Array;
  readonly spin: Float32Array;
  readonly size: Float32Array;
  readonly size0: Float32Array;
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
  readonly a: Float32Array;
  readonly seed: Uint32Array;

  aliveCount = 0;
  totalSpawned = 0;
  dropped = 0;
  effectSeed = 0;
  origin: [number, number, number] = [0, 0, 0];
  yaw = 0;
  finished = false;

  private emitAcc = 0;
  private emitterTime = 0;
  private cosYaw = 1;
  private sinYaw = 0;

  constructor(compiled: CompiledEffect) {
    this.compiled = compiled;
    this.capacity = Math.max(1, Math.floor(compiled.maxParticles));
    const cap = this.capacity;
    this.posX = new Float32Array(cap);
    this.posY = new Float32Array(cap);
    this.posZ = new Float32Array(cap);
    this.velX = new Float32Array(cap);
    this.velY = new Float32Array(cap);
    this.velZ = new Float32Array(cap);
    this.age = new Float32Array(cap);
    this.life = new Float32Array(cap);
    this.rot = new Float32Array(cap);
    this.spin = new Float32Array(cap);
    this.size = new Float32Array(cap);
    this.size0 = new Float32Array(cap);
    this.r = new Float32Array(cap);
    this.g = new Float32Array(cap);
    this.b = new Float32Array(cap);
    this.a = new Float32Array(cap);
    this.seed = new Uint32Array(cap);
  }

  start(trigger: TriggerOptions = {}, seedOverride?: number): void {
    const origin = trigger.origin ?? [0, 0, 0];
    this.origin = [origin[0], origin[1], origin[2]];
    this.yaw = trigger.yaw ?? 0;
    this.cosYaw = Math.cos(this.yaw);
    this.sinYaw = Math.sin(this.yaw);
    this.effectSeed = ((seedOverride ?? trigger.seed ?? this.compiled.seed ?? 0) >>> 0);
    this.aliveCount = 0;
    this.totalSpawned = 0;
    this.dropped = 0;
    this.emitAcc = 0;
    this.emitterTime = 0;
    this.finished = false;
    const burst = Math.max(0, Math.floor(this.compiled.params.burst ?? 0));
    for (let i = 0; i < burst; i++) this.spawnOne();
  }

  private spawnOne(): void {
    if (this.aliveCount >= this.capacity) {
      this.dropped++;
      return;
    }
    const p = this.compiled.params;
    const spawnIndex = this.totalSpawned;
    const particleSeed = deriveParticleSeed(this.effectSeed, spawnIndex);
    this.totalSpawned++;
    const rnd = mulberry32(particleSeed);

    let lx = 0;
    let ly = 0;
    let lz = 0;
    let vx = 0;
    let vy = 0;
    let vz = 0;
    let rot = 0;
    let spin = 0;
    let size0 = 0.2;
    let cr = 1;
    let cg = 1;
    let cb = 1;
    let ca = 1;
    let life = 1;

    const kindId = this.kindId();
    const lifeMin = p.lifetime ? p.lifetime.min : 1;
    const lifeMax = p.lifetime ? p.lifetime.max : 1;
    const speedMin = p.speed ? p.speed.min : 0;
    const speedMax = p.speed ? p.speed.max : 0;
    const sizeMin = p.size ? p.size.min : 0.2;
    const sizeMax = p.size ? p.size.max : 0.2;
    const color = p.color;

    if (kindId === 0) {
      const shape = p.shape ?? "ring";
      if (shape === "sphere") {
        const u1 = rnd();
        const u2 = rnd();
        const u3 = rnd();
        const dirY = 2 * u2 - 1;
        const phi = 2 * Math.PI * u3;
        const rr = Math.sqrt(Math.max(0, 1 - dirY * dirY));
        const rad = (p.radius ?? 0) * Math.cbrt(u1);
        lx = rad * rr * Math.cos(phi);
        ly = rad * dirY;
        lz = rad * rr * Math.sin(phi);
      } else {
        const u1 = rnd();
        const u2 = rnd();
        const a0 = p.innerRadius ?? 0;
        const b0 = p.radius ?? 0;
        const rad = Math.sqrt(a0 * a0 + u1 * (b0 * b0 - a0 * a0));
        const th = 2 * Math.PI * u2;
        lx = rad * Math.cos(th);
        ly = 0;
        lz = rad * Math.sin(th);
      }
      life = mixRange(lifeMin, lifeMax, rnd());
      const uY = rnd();
      const phi = 2 * Math.PI * rnd();
      let diry: number;
      if (shape === "sphere") {
        diry = 2 * uY - 1;
      } else {
        diry = uY;
      }
      const rr = Math.sqrt(Math.max(0, 1 - diry * diry));
      const dirx = rr * Math.cos(phi);
      const dirz = rr * Math.sin(phi);
      const spd = mixRange(speedMin, speedMax, rnd());
      vx = dirx * spd;
      vy = diry * spd;
      vz = dirz * spd;
      rot = (rnd() * 2 - 1) * Math.PI;
      spin = (rnd() * 2 - 1) * INTERNAL_RECIPE.smoke.spinMax;
      size0 = mixRange(sizeMin, sizeMax, rnd());
      cr = color[0] ?? 1;
      cg = color[1] ?? 1;
      cb = color[2] ?? 1;
      ca = color[3] ?? 1;
    } else if (kindId === 1) {
      const u1 = rnd();
      const u2 = rnd();
      const u3 = rnd();
      const dirY = 2 * u2 - 1;
      const phi = 2 * Math.PI * u3;
      const rr = Math.sqrt(Math.max(0, 1 - dirY * dirY));
      const rad = (p.radius ?? 0) * Math.cbrt(u1);
      lx = rad * rr * Math.cos(phi);
      ly = rad * dirY;
      lz = rad * rr * Math.sin(phi);
      life = mixRange(lifeMin, lifeMax, rnd());
      const uY = rnd();
      const vPhi = 2 * Math.PI * rnd();
      const vyDir = 2 * uY - 1;
      const rxz = Math.sqrt(Math.max(0, 1 - vyDir * vyDir));
      const spd = mixRange(speedMin, speedMax, rnd());
      vx = rxz * Math.cos(vPhi) * spd;
      vy = vyDir * spd;
      vz = rxz * Math.sin(vPhi) * spd;
      rot = 0;
      spin = 0;
      size0 = mixRange(sizeMin, sizeMax, rnd());
      cr = color[0] ?? 1;
      cg = color[1] ?? 1;
      cb = color[2] ?? 1;
      ca = color[3] ?? 1;
    } else {
      const u1 = rnd();
      const u2 = rnd();
      const a0 = p.innerRadius ?? 0;
      const b0 = p.radius ?? 0;
      const rad = Math.sqrt(a0 * a0 + u1 * (b0 * b0 - a0 * a0));
      const th = 2 * Math.PI * u2;
      lx = rad * Math.cos(th);
      ly = 0;
      lz = rad * Math.sin(th);
      life = mixRange(lifeMin, lifeMax, rnd());
      const coneCos = Math.cos((INTERNAL_RECIPE.debris.coneHalfAngleDeg * Math.PI) / 180);
      const cosT = 1 - rnd() * (1 - coneCos);
      const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
      const phi = 2 * Math.PI * rnd();
      const spd = mixRange(speedMin, speedMax, rnd());
      vx = sinT * Math.cos(phi) * spd;
      vy = cosT * spd;
      vz = sinT * Math.sin(phi) * spd;
      rot = (rnd() * 2 - 1) * Math.PI;
      spin = (rnd() * 2 - 1) * INTERNAL_RECIPE.debris.spinMax;
      size0 = mixRange(sizeMin, sizeMax, rnd());
      cr = color[0] ?? 1;
      cg = color[1] ?? 1;
      cb = color[2] ?? 1;
      ca = 1;
    }

    let size = size0;
    if (kindId === 0) size = size0 * evalScalarCurve(INTERNAL_RECIPE.smoke.sizeCurve, 0);

    const cosY = this.cosYaw;
    const sinY = this.sinYaw;
    const i = this.aliveCount;
    this.posX[i] = lx * cosY + lz * sinY + this.origin[0];
    this.posY[i] = ly + this.origin[1];
    this.posZ[i] = -lx * sinY + lz * cosY + this.origin[2];
    this.velX[i] = vx * cosY + vz * sinY;
    this.velY[i] = vy;
    this.velZ[i] = -vx * sinY + vz * cosY;
    this.age[i] = 0;
    this.life[i] = life;
    this.rot[i] = rot;
    this.spin[i] = spin;
    this.size[i] = size;
    this.size0[i] = size0;
    this.r[i] = cr;
    this.g[i] = cg;
    this.b[i] = cb;
    this.a[i] = ca;
    this.seed[i] = particleSeed;
    this.aliveCount++;
  }

  private kindId(): number {
    switch (this.compiled.type) {
      case "smoke":
        return 0;
      case "spark":
        return 1;
      case "debris":
        return 2;
      default:
        return 0;
    }
  }

  tick(dt: number): void {
    if (typeof dt !== "number" || !Number.isFinite(dt)) {
      throw new TypeError("dt must be a finite number");
    }
    let step = dt;
    if (step < 0) step = 0;
    if (step > 0.1) step = 0.1;

    const p: EffectParams = this.compiled.params;
    const kindId = this.kindId();
    const duration = p.duration ?? 0;
    const rate = p.rate ?? 0;
    if (this.emitterTime < duration || duration === 0) {
      this.emitterTime += step;
      this.emitAcc += rate * step;
      let n = Math.floor(this.emitAcc);
      this.emitAcc -= n;
      if (n > 0) {
        const capLeft = Math.max(0, this.capacity - this.aliveCount);
        if (n > capLeft + 1000000) n = capLeft + 1000000;
        for (let k = 0; k < n; k++) this.spawnOne();
      }
    }

    const color = p.color;
    const cR = color[0] ?? 1;
    const cG = color[1] ?? 1;
    const cB = color[2] ?? 1;
    const cA = color[3] ?? 1;
    let dragK = 0;
    let accelY = 0;
    switch (this.compiled.type) {
      case "smoke":
        dragK = INTERNAL_RECIPE.smoke.drag;
        accelY = INTERNAL_RECIPE.smoke.lift;
        break;
      case "spark":
        dragK = INTERNAL_RECIPE.spark.drag;
        accelY = p.gravity ?? 0;
        break;
      case "debris":
        dragK = 0;
        accelY = INTERNAL_RECIPE.debris.gravity;
        break;
      default:
        break;
    }
    const dragFactor = dragK > 0 ? Math.exp(-dragK * step) : 1;

    let count = this.aliveCount;
    let i = 0;
    while (i < count) {
      const life = this.life[i];
      const nextAge = this.age[i] + step;
      if (nextAge >= life) {
        count--;
        if (i !== count) {
          this.posX[i] = this.posX[count];
          this.posY[i] = this.posY[count];
          this.posZ[i] = this.posZ[count];
          this.velX[i] = this.velX[count];
          this.velY[i] = this.velY[count];
          this.velZ[i] = this.velZ[count];
          this.age[i] = this.age[count];
          this.life[i] = this.life[count];
          this.rot[i] = this.rot[count];
          this.spin[i] = this.spin[count];
          this.size[i] = this.size[count];
          this.size0[i] = this.size0[count];
          this.r[i] = this.r[count];
          this.g[i] = this.g[count];
          this.b[i] = this.b[count];
          this.a[i] = this.a[count];
          this.seed[i] = this.seed[count];
        }
        continue;
      }
      this.age[i] = nextAge;
      const t = nextAge / life;

      let vx = this.velX[i];
      let vy = this.velY[i];
      let vz = this.velZ[i];
      vy += accelY * step;
      if (dragK > 0) {
        vx *= dragFactor;
        vy *= dragFactor;
        vz *= dragFactor;
      }
      this.rot[i] += this.spin[i] * step;

      if (kindId === 0) {
        this.size[i] = this.size0[i] * evalScalarCurve(INTERNAL_RECIPE.smoke.sizeCurve, t);
        const af = evalScalarCurve(INTERNAL_RECIPE.smoke.alphaCurve, t);
        this.r[i] = cR;
        this.g[i] = cG;
        this.b[i] = cB;
        this.a[i] = cA * af;
      } else if (kindId === 1) {
        const cc = INTERNAL_RECIPE.spark.color;
        if (t <= cc.midTime) {
          const u = t / cc.midTime;
          this.r[i] = lerp(cR, cc.midR, u);
          this.g[i] = lerp(cG, cG * cc.midGFactor, u);
          this.b[i] = lerp(cB, cB * cc.midBFactor, u);
          this.a[i] = lerp(cA, cA * cc.midAFactor, u);
        } else {
          const u = (t - cc.midTime) / (1 - cc.midTime);
          this.r[i] = lerp(cc.midR, cR * cc.endRFactor, u);
          this.g[i] = lerp(cG * cc.midGFactor, cG * cc.endGFactor, u);
          this.b[i] = lerp(cB * cc.midBFactor, cB * cc.endBFactor, u);
          this.a[i] = lerp(cA * cc.midAFactor, cc.endAFactor, u);
        }
        this.size[i] = this.size0[i] * evalScalarCurve(INTERNAL_RECIPE.spark.sizeCurve, t);
      } else {
        this.size[i] = this.size0[i] * evalScalarCurve(INTERNAL_RECIPE.debris.sizeCurve, t);
        this.r[i] = cR;
        this.g[i] = cG;
        this.b[i] = cB;
        this.a[i] = 1;
      }

      this.posX[i] += vx * step;
      this.posY[i] += vy * step;
      this.posZ[i] += vz * step;
      this.velX[i] = vx;
      this.velY[i] = vy;
      this.velZ[i] = vz;
      i++;
    }
    this.aliveCount = count;

    if (!this.finished && duration > 0 && this.emitterTime >= duration && this.aliveCount === 0) {
      this.finished = true;
    }
  }

  snapshot(): Snapshot {
    const n = this.aliveCount;
    const scratch = new ArrayBuffer(4);
    const dv = new DataView(scratch);
    let h = 2166136261;
    const hashFloat = (arr: Float32Array): void => {
      for (let i = 0; i < n; i++) {
        dv.setFloat32(0, arr[i], true);
        h = fnvByte(h, dv.getUint8(0));
        h = fnvByte(h, dv.getUint8(1));
        h = fnvByte(h, dv.getUint8(2));
        h = fnvByte(h, dv.getUint8(3));
      }
    };
    hashFloat(this.posX);
    hashFloat(this.posY);
    hashFloat(this.posZ);
    hashFloat(this.velX);
    hashFloat(this.velY);
    hashFloat(this.velZ);
    hashFloat(this.age);
    hashFloat(this.life);
    hashFloat(this.rot);
    hashFloat(this.spin);
    hashFloat(this.size);
    hashFloat(this.size0);
    hashFloat(this.r);
    hashFloat(this.g);
    hashFloat(this.b);
    hashFloat(this.a);
    for (let i = 0; i < n; i++) {
      dv.setUint32(0, this.seed[i] >>> 0, true);
      h = fnvByte(h, dv.getUint8(0));
      h = fnvByte(h, dv.getUint8(1));
      h = fnvByte(h, dv.getUint8(2));
      h = fnvByte(h, dv.getUint8(3));
    }
    for (const counter of [n, this.totalSpawned, this.dropped]) {
      dv.setUint32(0, counter >>> 0, true);
      h = fnvByte(h, dv.getUint8(0));
      h = fnvByte(h, dv.getUint8(1));
      h = fnvByte(h, dv.getUint8(2));
      h = fnvByte(h, dv.getUint8(3));
    }
    return {
      hash: (h >>> 0).toString(16).padStart(8, "0"),
      aliveCount: n,
      totalSpawned: this.totalSpawned,
      dropped: this.dropped,
      posX: this.posX.slice(0, n),
      posY: this.posY.slice(0, n),
      posZ: this.posZ.slice(0, n),
      velX: this.velX.slice(0, n),
      velY: this.velY.slice(0, n),
      velZ: this.velZ.slice(0, n),
      age: this.age.slice(0, n),
      life: this.life.slice(0, n),
      rot: this.rot.slice(0, n),
      spin: this.spin.slice(0, n),
      size: this.size.slice(0, n),
      size0: this.size0.slice(0, n),
      r: this.r.slice(0, n),
      g: this.g.slice(0, n),
      b: this.b.slice(0, n),
      a: this.a.slice(0, n),
      seed: this.seed.slice(0, n),
    };
  }
}

