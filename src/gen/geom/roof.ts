import type { BufferGeometry } from "three";
import { E5, E5_PROVENANCE } from "../data/geometryE5";
import type { E5Name } from "../data/geometryE5";
import { Jg } from "./base";

export { E5, E5_PROVENANCE };
export type { E5Name };

const cache = new Map<string, BufferGeometry>();

/** Vendor `$g(name)`: lazily builds the baked roof/landmark geometry from `E5`. */
export function $g(name: string): BufferGeometry | undefined {
  if (!Object.prototype.hasOwnProperty.call(E5, name)) return undefined;
  const key = name as E5Name;
  let geometry = cache.get(key);
  if (!geometry) {
    geometry = Jg(E5[key]);
    cache.set(key, geometry);
  }
  return geometry;
}

export const roofGeometry = $g;
