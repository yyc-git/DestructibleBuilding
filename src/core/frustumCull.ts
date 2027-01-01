// 纯函数视锥体剔除（与 v2 FrustumCullCompute.ts 同式，零 three 依赖）。
// boxData 布局：每框 6 floats [minX, minY, minZ, maxX, maxY, maxZ]
// planeData 布局：6 平面，每面 4 floats [nx, ny, nz, d]（已归一化）

export type PlaneLike = {
  normal: { x: number; y: number; z: number };
  constant: number;
};

export type FrustumLike = {
  planes: Array<PlaneLike>;
};

export const PLANE_FLOAT_COUNT = 4;
export const BOX_FLOAT_COUNT = 6;
export const FRUSTUM_PLANE_COUNT = 6;
export const FRUSTUM_PLANE_DATA_LENGTH = FRUSTUM_PLANE_COUNT * PLANE_FLOAT_COUNT;

export const packFrustumPlaneDataInto = (frustum: FrustumLike, data: Float32Array): void => {
  if (data.length < FRUSTUM_PLANE_DATA_LENGTH) {
    throw new Error(`planeData buffer too small: ${data.length}, need ${FRUSTUM_PLANE_DATA_LENGTH}`);
  }
  for (let i = 0; i < FRUSTUM_PLANE_COUNT; i += 1) {
    const plane = frustum.planes[i];
    const nx = plane.normal.x;
    const ny = plane.normal.y;
    const nz = plane.normal.z;
    const d = plane.constant;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const inv = len > 0 ? 1 / len : 0;
    const offset = i * PLANE_FLOAT_COUNT;
    data[offset] = nx * inv;
    data[offset + 1] = ny * inv;
    data[offset + 2] = nz * inv;
    data[offset + 3] = d * inv;
  }
};

export const boxInFrustum = (planeData: Float32Array, boxData: Float32Array, base: number): boolean => {
  const minX = boxData[base];
  const minY = boxData[base + 1];
  const minZ = boxData[base + 2];
  const maxX = boxData[base + 3];
  const maxY = boxData[base + 4];
  const maxZ = boxData[base + 5];

  for (let p = 0; p < FRUSTUM_PLANE_COUNT; p += 1) {
    const offset = p * PLANE_FLOAT_COUNT;
    const nx = planeData[offset];
    const ny = planeData[offset + 1];
    const nz = planeData[offset + 2];
    const d = planeData[offset + 3];

    const px = nx > 0 ? maxX : minX;
    const py = ny > 0 ? maxY : minY;
    const pz = nz > 0 ? maxZ : minZ;

    if (nx * px + ny * py + nz * pz + d < 0) return false;
  }
  return true;
};

export const computeVisibleIndices = (
  planeData: Float32Array,
  boxData: Float32Array,
  boxCount: number,
  visibilityData: Uint8Array | null,
  outIndices: Uint32Array,
): number => {
  let count = 0;
  for (let i = 0; i < boxCount; i += 1) {
    if (visibilityData !== null && (visibilityData[i] & 1) === 0) continue;
    if (boxInFrustum(planeData, boxData, i * BOX_FLOAT_COUNT)) {
      outIndices[count] = i;
      count += 1;
    }
  }
  return count;
};

export const frustumPlaneDataEqual = (a: Float32Array, b: Float32Array): boolean => {
  for (let i = 0; i < FRUSTUM_PLANE_DATA_LENGTH; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
};
