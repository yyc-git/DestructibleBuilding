// bug-files: demos/v3-1-1-demo/src/gen/destroy/city.ts
// test-change: C1-fix 🟡2/🟡6 — 同帧重复踩踏 (block,floor) 去重 + city 级全局槽位 pendingSlot 不碰撞
import { Box3, Vector3 } from "three";
import { DestroyCity } from "../src/gen/destroy/city";
import { tileIndex } from "../src/gen/layout";
import type { Block, Part } from "../src/gen/types";

const STOMP = { kind: "stomp", height: 44, power: 0.83 };

function makePart(block: Block, kind: string, f: number, x: number, y: number, z: number, w: number, h: number, d: number): Part {
  const box = new Box3(new Vector3(x - w / 2, y - h / 2, z - d / 2), new Vector3(x + w / 2, y + h / 2, z + d / 2));
  const part: Part = {
    b: block,
    f,
    kind,
    x,
    y,
    z,
    w,
    h,
    d,
    solid: true,
    items: [],
    dead: false,
    box,
    id: block.parts.length,
  };
  part.tile = tileIndex(block, x, z);
  block.parts.push(part);
  while (block.layers.length <= f) block.layers.push([]);
  block.layers[f].push(part);
  return part;
}

function makeBlock(floors: number, x = 0, z = 0): Block {
  return {
    x,
    z,
    floors,
    style: 3,
    variant: 0,
    design: 0,
    kind: "r",
    retail: true,
    traditional: false,
    parts: [],
    layers: Array.from({ length: floors + 1 }, () => []),
    tiles: Array.from({ length: floors + 1 }, () => Array.from({ length: 36 }, () => null)),
    facades: Array.from({ length: floors }, () => []),
    failed: Number.POSITIVE_INFINITY,
    lost: 0,
  } as unknown as Block;
}

function blockWithFloors(x: number, z: number, floors: number): Block {
  const block = makeBlock(floors, x, z);
  for (let f = 0; f <= floors; f += 1) makePart(block, "wall", f, x, f * 3.6 + 1.8, z, 3, 3.6, 0.28);
  return block;
}

function makeCity(blocks: Block[]): { city: DestroyCity; fxCollapse: string[]; onCollapse: string[] } {
  const fxCollapse: string[] = [];
  const onCollapse: string[] = [];
  const fx = {
    rubble: { impact() {} },
    collapse(b: Block, f: number) {
      fxCollapse.push(`${b.x}:${f}`);
    },
  };
  const city = new DestroyCity({ add() {}, remove() {} }, "bay", fx);
  city.onCollapse = (b, f) => onCollapse.push(`${b.x}:${f}`);
  const grid = 10;
  const stubs = Array.from({ length: grid * grid }, (_v, i) => ({
    x: -10000 - i,
    z: -10000 - i,
    floors: 0,
    parts: [],
    layers: [],
    park: true,
  })) as unknown as Block[];
  for (const block of blocks) {
    city.parts.push(...block.parts);
    const a = Math.floor((block.x + city.span) / 32);
    const r = Math.floor((block.z + city.span) / 32);
    if (a >= 0 && a < grid && r >= 0 && r < grid) stubs[a * grid + r] = block;
  }
  city.blocks = stubs;
  return { city, fxCollapse, onCollapse };
}

function drain(city: DestroyCity): void {
  let guard = 0;
  while (city.pending.length > 0 && guard < 100) {
    city.tick(1, { x: 0, y: 0, z: 0 });
    guard += 1;
  }
  expect(city.pending.length).toBe(0);
}

describe("🟡2/🟡6 stomp 去重与全局槽位", () => {
  test("同帧连续两次 stomp 到同一楼：每 (block,floor) 只入队 1 次，onCollapse/fx.collapse 各 1 次", () => {
    const block = blockWithFloors(0, 0, 2);
    const { city, fxCollapse, onCollapse } = makeCity([block]);
    city.impact(new Vector3(0, 0, 0), 5, 44, STOMP);
    city.impact(new Vector3(0, 0, 0), 5, 44, STOMP);
    expect(city.pending.length).toBe(3);
    const keys = city.pending.map((e) => `${e.b.x},${e.b.z}:${e.f}`);
    expect(keys).toEqual(["0,0:0", "0,0:1", "0,0:2"]);
    expect(new Set(keys).size).toBe(keys.length);
    drain(city);
    expect(fxCollapse.length).toBe(3);
    expect(new Set(fxCollapse)).toEqual(new Set(["0:0", "0:1", "0:2"]));
    expect(onCollapse.length).toBe(3);
    expect(new Set(onCollapse)).toEqual(new Set(["0:0", "0:1", "0:2"]));
    expect(block.parts.every((p) => p.dead)).toBe(true);
  });

  test("全局槽位 pendingSlot：连续两次 stomp 两批 after 无重复", () => {
    const a = blockWithFloors(0, 0, 2);
    const b = blockWithFloors(40, 0, 2);
    const { city } = makeCity([a, b]);
    city.impact(new Vector3(0, 0, 0), 5, 44, STOMP);
    expect(city.pendingSlot).toBe(3);
    city.impact(new Vector3(40, 0, 0), 5, 44, STOMP);
    expect(city.pendingSlot).toBe(6);
    const afters = city.pending.map((e) => e.after);
    expect(afters.length).toBe(6);
    expect(new Set(afters).size).toBe(6);
    const bEntries = city.pending.filter((e) => e.b === b);
    expect(bEntries.map((e) => e.f)).toEqual([0, 1, 2]);
    expect(bEntries.map((e) => e.after)).toEqual([0.165 + 3 / 60, 0.165 + 4 / 60, 0.165 + 5 / 60]);
  });

  test("对已有 pending / 已塌楼层的再次 stomp 跳过，不重复 onCollapse", () => {
    const block = blockWithFloors(0, 0, 2);
    const { city, fxCollapse, onCollapse } = makeCity([block]);
    city.impact(new Vector3(0, 0, 0), 5, 44, STOMP);
    city.tick(0.17, { x: 0, y: 0, z: 0 });
    expect(city.pending.map((e) => e.f)).toEqual([1, 2]);
    city.impact(new Vector3(0, 0, 0), 5, 44, STOMP);
    expect(city.pending.map((e) => e.f)).toEqual([1, 2]);
    drain(city);
    expect(fxCollapse.length).toBe(3);
    expect(new Set(fxCollapse)).toEqual(new Set(["0:0", "0:1", "0:2"]));
    expect(onCollapse.length).toBe(3);
    expect(new Set(onCollapse)).toEqual(new Set(["0:0", "0:1", "0:2"]));
  });

  test("reset 归零 pendingSlot 与 pendingDone，下一次踩踏从槽位 0 起算", () => {
    const block = blockWithFloors(0, 0, 2);
    const { city } = makeCity([block]);
    city.impact(new Vector3(0, 0, 0), 5, 44, STOMP);
    expect(city.pendingSlot).toBe(3);
    city.reset();
    expect(city.pendingSlot).toBe(0);
    city.impact(new Vector3(0, 0, 0), 5, 44, STOMP);
    expect(city.pending.map((e) => e.after)).toEqual([0.165, 0.165 + 1 / 60, 0.165 + 2 / 60]);
  });

  test("连续 10 次顺序 stomp（每次排空队列）：每批首批 after 始终在 [0.165, 0.25]，排空后 pendingSlot 归零", () => {
    const blocks = Array.from({ length: 10 }, (_v, i) => blockWithFloors(-144 + i * 32, 0, 2));
    const { city } = makeCity(blocks);
    for (const block of blocks) {
      city.impact(new Vector3(block.x, 0, block.z), 5, 44, STOMP);
      const afters = city.pending.map((e) => e.after);
      expect(afters.length).toBe(3);
      expect(afters[0]).toBeGreaterThanOrEqual(0.165);
      expect(afters[0]).toBeLessThanOrEqual(0.25);
      expect(afters).toEqual([0.165, 0.165 + 1 / 60, 0.165 + 2 / 60]);
      drain(city);
      expect(city.pendingSlot).toBe(0);
    }
  });

  test("同帧双踩同一楼：after 无重复且从 0.165 起算", () => {
    const block = blockWithFloors(0, 0, 2);
    const { city } = makeCity([block]);
    city.impact(new Vector3(0, 0, 0), 5, 44, STOMP);
    city.impact(new Vector3(0, 0, 0), 5, 44, STOMP);
    const afters = city.pending.map((e) => e.after);
    expect(afters).toEqual([0.165, 0.165 + 1 / 60, 0.165 + 2 / 60]);
    expect(new Set(afters).size).toBe(afters.length);
  });
});
