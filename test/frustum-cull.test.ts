// bug-files: demos/v3-1-1-demo/src/core/frustumCull.ts
import * as THREE from "three";
import {
  BOX_FLOAT_COUNT,
  FRUSTUM_PLANE_DATA_LENGTH,
  PLANE_FLOAT_COUNT,
  computeVisibleIndices,
  frustumPlaneDataEqual,
  packFrustumPlaneDataInto,
} from "../src/core/frustumCull";

function makePlaneData(camera: THREE.PerspectiveCamera): Float32Array {
  camera.updateMatrixWorld(true);
  const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(m);
  const data = new Float32Array(FRUSTUM_PLANE_DATA_LENGTH);
  packFrustumPlaneDataInto(frustum, data);
  return data;
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe("frustumCull pure functions", () => {
  test("constants layout", () => {
    expect(PLANE_FLOAT_COUNT).toBe(4);
    expect(BOX_FLOAT_COUNT).toBe(6);
    expect(FRUSTUM_PLANE_DATA_LENGTH).toBe(24);
  });

  test("packFrustumPlaneDataInto normalizes planes and throws on small buffer", () => {
    const frustum = {
      planes: [
        { normal: { x: 3, y: 0, z: 0 }, constant: 6 },
        { normal: { x: -2, y: 0, z: 0 }, constant: 4 },
        { normal: { x: 0, y: 4, z: 0 }, constant: 8 },
        { normal: { x: 0, y: -4, z: 0 }, constant: 8 },
        { normal: { x: 0, y: 0, z: 5 }, constant: 5 },
        { normal: { x: 0, y: 0, z: -5 }, constant: 5 },
      ],
    };
    const data = new Float32Array(FRUSTUM_PLANE_DATA_LENGTH);
    packFrustumPlaneDataInto(frustum, data);
    expect(Array.from(data.slice(0, 4))).toEqual([1, 0, 0, 2]);
    expect(Array.from(data.slice(4, 8))).toEqual([-1, 0, 0, 2]);
    expect(Array.from(data.slice(8, 12))).toEqual([0, 1, 0, 2]);
    expect(() => packFrustumPlaneDataInto(frustum, new Float32Array(23))).toThrow(/too small/);
  });

  test("computeVisibleIndices matches THREE.Frustum.intersectsBox brute force and reuses buffers", () => {
    const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 4000);
    camera.position.set(0, 40, 80);
    camera.lookAt(0, 10, 0);
    const planeData = makePlaneData(camera);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const rand = lcg(20261225);
    const boxCount = 240;
    const boxes = new Float32Array(boxCount * BOX_FLOAT_COUNT);
    const three: boolean[] = [];
    let insideCount = 0;
    for (let i = 0; i < boxCount; i += 1) {
      const cx = (rand() - 0.5) * 400;
      const cy = rand() * 90;
      const cz = (rand() - 0.5) * 400;
      const hx = 2 + rand() * 18;
      const hz = 2 + rand() * 18;
      const hy = 1 + rand() * 20;
      const base = i * BOX_FLOAT_COUNT;
      boxes[base] = cx - hx;
      boxes[base + 1] = cy;
      boxes[base + 2] = cz - hz;
      boxes[base + 3] = cx + hx;
      boxes[base + 4] = cy + hy;
      boxes[base + 5] = cz + hz;
      const visible = frustum.intersectsBox(new THREE.Box3(new THREE.Vector3(cx - hx, cy, cz - hz), new THREE.Vector3(cx + hx, cy + hy, cz + hz)));
      three.push(visible);
      if (visible) insideCount += 1;
    }
    expect(insideCount).toBeGreaterThan(10);
    expect(insideCount).toBeLessThan(boxCount - 10);

    const out = new Uint32Array(boxCount);
    const count = computeVisibleIndices(planeData, boxes, boxCount, null, out);
    const got = Array.from(out.slice(0, count));
    const expected: number[] = [];
    for (let i = 0; i < boxCount; i += 1) if (three[i]) expected.push(i);
    expect(got).toEqual(expected);

    const outRef = out;
    const before = count;
    for (let k = 0; k < 50; k += 1) {
      const c = computeVisibleIndices(planeData, boxes, boxCount, null, out);
      expect(c).toBe(before);
    }
    expect(out).toBe(outRef);
    expect(out.buffer).toBe(outRef.buffer);
  });

  test("visibilityData bit0 filters candidates and is not written", () => {
    const camera = new THREE.PerspectiveCamera(70, 1, 1, 1000);
    camera.position.set(0, 0, 50);
    camera.lookAt(0, 0, 0);
    const planeData = makePlaneData(camera);
    const boxData = new Float32Array([
      -10, -10, -10, 10, 10, 10,
      -10, -10, -10, 10, 10, 10,
      -10, -10, -10, 10, 10, 10,
    ]);
    const visibility = new Uint8Array([1, 0, 3]);
    const out = new Uint32Array(3);
    const count = computeVisibleIndices(planeData, boxData, 3, visibility, out);
    expect(Array.from(out.slice(0, count))).toEqual([0, 2]);
    expect(visibility[0] === 1 && visibility[1] === 0 && visibility[2] === 3).toBe(true);
  });

  test("frustumPlaneDataEqual exact compare", () => {
    const a = new Float32Array(FRUSTUM_PLANE_DATA_LENGTH);
    const b = new Float32Array(FRUSTUM_PLANE_DATA_LENGTH);
    expect(frustumPlaneDataEqual(a, b)).toBe(true);
    b[23] = 1e-6;
    expect(frustumPlaneDataEqual(a, b)).toBe(false);
    b[23] = 0;
    expect(frustumPlaneDataEqual(a, b)).toBe(true);
  });
});
