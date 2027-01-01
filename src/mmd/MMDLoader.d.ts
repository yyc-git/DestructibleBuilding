declare module "three/examples/jsm/loaders/MMDLoader.js" {
  import type * as THREE from "three";

  export class MMDLoader {
    constructor(manager?: unknown);
    setResourcePath(path: string): this;
    load(
      url: string,
      onLoad: (mesh: THREE.SkinnedMesh) => void,
      onProgress?: (event: ProgressEvent) => void,
      onError?: (error: unknown) => void,
    ): void;
  }
}
