export function hashString32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mix32(input: number): number {
  let x = (input + 0x9e3779b9) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return (x ^ (x >>> 15)) >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function deriveParticleSeed(effectSeed: number, spawnIndex: number): number {
  return mix32((effectSeed ^ Math.imul(spawnIndex + 1, 0x9e3779b1)) >>> 0);
}

export function derivePhaseSeed(triggerSeed: number, phaseName: string, phaseIndex: number): number {
  return mix32((triggerSeed ^ hashString32(phaseName) ^ Math.imul(phaseIndex + 1, 0x85ebca6b)) >>> 0);
}
