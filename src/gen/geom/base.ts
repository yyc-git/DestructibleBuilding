import {
  BoxGeometry,
  type BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  PlaneGeometry,
  Quaternion,
  Shape,
  Vector3,
} from "three";

export type ColorValue = number | string | Color;

export interface ColoredGeometryBuilder {
  box(color: ColorValue, x: number, y: number, z: number, sx: number, sy: number, sz: number): void;
  rod(color: ColorValue, from: [number, number, number], to: [number, number, number], radius: number, radiusTop?: number): void;
  path(color: ColorValue, radius: number, ...points: [number, number, number][]): void;
  tri(color: ColorValue, a: Vector3, b: Vector3, c: Vector3): void;
}

const Y_AXIS = new Vector3(0, 1, 0);

/**
 * Vendor `Ta`: vertex-colored buffer geometry builder. Callbacks append triangles /
 * transformed unit geometry, then a non-indexed BufferGeometry with position + color
 * attributes is returned (normals computed).
 */
export function buildColoredGeometry(build: (b: ColoredGeometryBuilder) => void): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const v = new Vector3();
  const color = new Color();
  const unitBox = new BoxGeometry(1, 1, 1);
  const unitRod = new CylinderGeometry(1, 1, 1, 6, 1, true);

  const push = (p: Vector3) => {
    positions.push(p.x, p.y, p.z);
    colors.push(color.r, color.g, color.b);
  };
  const tri = (c: ColorValue, a: Vector3, b: Vector3, d: Vector3) => {
    color.set(c);
    push(a);
    push(b);
    push(d);
  };
  const transformed = (
    geometry: BufferGeometry,
    c: ColorValue,
    offset: Vector3,
    scale: Vector3,
    rotation?: Quaternion,
  ) => {
    color.set(c);
    const index = geometry.index!;
    const position = geometry.getAttribute("position");
    for (let i = 0; i < index.count; i += 1) {
      v.fromBufferAttribute(position as BufferAttribute, index.getX(i))
        .multiply(scale);
      if (rotation) v.applyQuaternion(rotation);
      push(v.add(offset));
    }
  };
  const box = (c: ColorValue, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    transformed(unitBox, c, new Vector3(x, y, z), new Vector3(sx, sy, sz));
  };
  const rod = (
    c: ColorValue,
    from: [number, number, number],
    to: [number, number, number],
    radius: number,
    radiusTop: number = radius,
  ) => {
    const a = new Vector3(...from);
    const b = new Vector3(...to);
    const delta = b.clone().sub(a);
    const geometry = radiusTop === radius ? unitRod : new CylinderGeometry(radiusTop / radius, 1, 1, 6, 1, true);
    transformed(
      geometry,
      c,
      a.lerp(b, 0.5),
      new Vector3(radius, delta.length(), radius),
      new Quaternion().setFromUnitVectors(Y_AXIS, delta.normalize()),
    );
  };
  const path = (c: ColorValue, radius: number, ...points: [number, number, number][]) => {
    for (let i = 1; i < points.length; i += 1) rod(c, points[i - 1], points[i], radius);
  };

  build({ box, rod, path, tri });

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export const LEAF_COLOR = 0xffffff;

export interface AtlasItemLike {
  i: number;
  rect?: [number, number, number, number];
}

/**
 * Vendor `Y3(items, base=plane)`: clones the base geometry and attaches a per-item
 * `atlasRect` (vec4) attribute consumed by `pf`/`atlasMaterial` UV patch.
 */
export function attachAtlasRect<T extends BufferGeometry>(base: T, items: readonly AtlasItemLike[]): T {
  const clone = base.clone();
  const arr = new Float32Array(items.length * 4);
  for (const item of items) {
    if (item.rect) arr.set(item.rect, item.i * 4);
  }
  clone.setAttribute("atlasRect", new Float32BufferAttribute(arr, 4));
  return clone as T;
}

/** Vendor `Ny` / H7: low-poly leaf geometry (deformed icosahedron + 2 shards per face). */
export function createLeafGeometry(): BufferGeometry {
  return buildColoredGeometry(({ tri }) => {
    const position = new IcosahedronGeometry(0.88, 1).getAttribute("position");
    const warp = (index: number) => {
      const p = new Vector3().fromBufferAttribute(position as BufferAttribute, index);
      return p.multiplyScalar(1 + 0.085 * Math.sin(19 * p.x + 31 * p.z + 7 * p.y));
    };
    for (let i = 0; i < position.count; i += 3) {
      const a = warp(i);
      const b = warp(i + 1);
      const c = warp(i + 2);
      const base = new Color(LEAF_COLOR).multiplyScalar(0.7 + 0.27 * a.y + 0.115 * Math.sin(i));
      tri(base, a, b, c);
      const l = a.clone().lerp(b, 0.32);
      const cc = l.clone().multiplyScalar(1.19);
      const d = cc
        .clone()
        .multiplyScalar(1.14 + 0.11 * Math.sin(i * 7))
        .add(new Vector3(0.07 * Math.sin(i), -0.147, 0.06 * Math.cos(i)));
      const h = c.clone().sub(b).multiplyScalar(0.32);
      tri(base.multiplyScalar(1.41), a, cc.clone().add(h), d);
      tri(base.multiplyScalar(1.18), a, d, cc.clone().sub(h));
    }
  });
}

/** Vendor `$y` / F7: BoxGeometry(1, 1, 1). */
export function createBoxGeometry(): BoxGeometry {
  return new BoxGeometry(1, 1, 1);
}

/** Vendor `eb` / q7: CylinderGeometry(1, 1, 1, 8). */
export function createCylinderGeometry(): CylinderGeometry {
  return new CylinderGeometry(1, 1, 1, 8);
}

/** Vendor `nb` / $7: PlaneGeometry(1, 1). */
export function createPlaneGeometry(): PlaneGeometry {
  return new PlaneGeometry(1, 1);
}

/** Vendor `ob` = S7(): arched window ExtrudeGeometry (steps 1, depth 1, curveSegments 9). */
export function createArchGeometry(): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(-0.5, 0.5);
  shape.lineTo(-0.5, -0.5);
  shape.bezierCurveTo(-0.49, 0.64, 0.49, 0.64, 0.5, -0.5);
  shape.lineTo(0.5, 0.5);
  shape.closePath();
  return new ExtrudeGeometry(shape, { steps: 1, depth: 1, curveSegments: 9, bevelEnabled: false }).translate(0, 0, -0.5);
}

/**
 * Vendor `Jg([positions, faces])`: builds the vertex-colored roof/prop geometry from a
 * baked e5 table. positions are /1e4 scaled; faces are (colorHex, i0, i1, i2) per triangle.
 */
export function Jg(table: [number[], number[]]): BufferGeometry {
  const [positions, faces] = table;
  const verts: number[] = [];
  const colors: number[] = [];
  const color = new Color();
  for (let a = 0; a < faces.length; a += 4) {
    color.setHex(faces[a]);
    for (let r = 1; r <= 3; r += 1) {
      const l = faces[a + r] * 3;
      verts.push(positions[l] / 1e4, positions[l + 1] / 1e4, positions[l + 2] / 1e4);
      colors.push(color.r, color.g, color.b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(verts, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
