export interface SoleShapeLike {
  low: number;
  right: number;
  forward: number;
  width: number;
  length: number;
  yaw: number;
  rows: [number, number][];
  pressure: unknown;
}

export interface ShoeStateLike {
  h: number;
  yaw: number;
  last: number;
  next: number;
  twist: number;
  shoeAngles: number[];
  shoeShapes: unknown;
  printMode: string;
  shoeFit: { scale: number; x: number; y: number; z: number };
  limitedHeight: boolean;
}

export interface ShoeShapeLike {
  x: number;
  z: number;
  width: number;
  length: number;
  yaw: number;
  rows: number[][];
  pressure: unknown;
}
