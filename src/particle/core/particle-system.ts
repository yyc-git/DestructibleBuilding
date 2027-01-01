import type { CompiledEffect, RendererType } from "./kinds";
import { compileEffect } from "./kinds";
import { EffectRuntime } from "./effect-runtime";
import type { TriggerOptions } from "./effect-runtime";
import type { EffectDef, EffectParams } from "./schema";

export interface SystemInstance {
  id: number;
  effectRef: string;
  compiled: CompiledEffect;
  runtime: EffectRuntime;
}

export interface SystemStats {
  alive: number;
  instances: number;
  dropped: number;
  activeRenderers: RendererType[];
}

export type EffectResolver = (effectRef: string) => EffectDef | null;

export interface SpawnOptions extends TriggerOptions {
  origin?: [number, number, number];
  yaw?: number;
  seed?: number;
  paramsOverride?: Record<string, unknown>;
}

export class ParticleSystem {
  readonly instances: SystemInstance[] = [];
  onCreate: ((instance: SystemInstance) => void) | null = null;
  onDispose: ((instance: SystemInstance) => void) | null = null;
  private nextId = 1;

  constructor(private readonly resolveDef: EffectResolver) {}

  spawnEffect(effectRef: string, opts: SpawnOptions = {}): SystemInstance | null {
    const def = this.resolveDef(effectRef);
    if (!def) return null;
    let params = def.params;
    if (opts.paramsOverride && Object.keys(opts.paramsOverride).length > 0) {
      params = { ...def.params, ...opts.paramsOverride } as EffectParams;
    }
    const compiled = compileEffect({ ...def, params });
    const runtime = new EffectRuntime(compiled);
    runtime.start({ origin: opts.origin, yaw: opts.yaw, seed: opts.seed });
    const instance: SystemInstance = {
      id: this.nextId++,
      effectRef,
      compiled,
      runtime,
    };
    this.instances.push(instance);
    if (this.onCreate) this.onCreate(instance);
    return instance;
  }

  tick(dt: number): void {
    for (const inst of this.instances) inst.runtime.tick(dt);
    let hasFinished = false;
    for (const inst of this.instances) {
      if (inst.runtime.finished) {
        hasFinished = true;
        break;
      }
    }
    if (!hasFinished) return;
    const kept: SystemInstance[] = [];
    for (const inst of this.instances) {
      if (inst.runtime.finished) {
        if (this.onDispose) this.onDispose(inst);
      } else {
        kept.push(inst);
      }
    }
    this.instances.length = 0;
    for (const inst of kept) this.instances.push(inst);
  }

  clear(): void {
    for (const inst of this.instances) {
      if (this.onDispose) this.onDispose(inst);
    }
    this.instances.length = 0;
  }

  dispose(): void {
    this.clear();
    this.onCreate = null;
    this.onDispose = null;
  }

  stats(): SystemStats {
    let alive = 0;
    let dropped = 0;
    const renderers = new Set<RendererType>();
    for (const inst of this.instances) {
      alive += inst.runtime.aliveCount;
      dropped += inst.runtime.dropped;
      if (inst.runtime.aliveCount > 0) renderers.add(inst.compiled.rendererType);
    }
    return {
      alive,
      instances: this.instances.length,
      dropped,
      activeRenderers: Array.from(renderers),
    };
  }

}
