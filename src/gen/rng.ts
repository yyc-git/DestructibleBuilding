/**
 * Deterministic LCG matching vendor `Uh`:
 *   i = (Math.imul(1664525, i) + 1013904223) >>> 0; return i / 4294967296
 * The vendor city builds one generator seeded with 3299 and consumes it in generation order
 * (only C7 facade randomization consumes it). Map-side per-block derivation is Phase 4 (D1).
 */

export const VENDOR_RNG_SEED = 3299;

export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
