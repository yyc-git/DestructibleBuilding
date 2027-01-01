export const BONE_MAP = {
  hips: "下半身",
  spine: "上半身",
  neck: "首",
  head: "頭",
  thigh: ["左足", "右足"],
  shin: ["左ひざ", "右ひざ"],
  foot: ["左足首", "右足首"],
  thighParent: ["腰キャンセル左", "腰キャンセル右"],
  upperBody2: "上半身2",
  shoulder: ["左肩", "右肩"],
  upperArm: ["左腕", "右腕"],
  foreArm: ["左ひじ", "右ひじ"],
  hand: ["左手首", "右手首"],
} as const;

export const FINGER_BONE_MAP = {
  thumb: [
    ["左親指０", "左親指１", "左親指２"],
    ["右親指０", "右親指１", "右親指２"],
  ],
  index: [
    ["左人指１", "左人指２", "左人指３"],
    ["右人指１", "右人指２", "右人指３"],
  ],
  middle: [
    ["左中指１", "左中指２", "左中指３"],
    ["右中指１", "右中指２", "右中指３"],
  ],
  ring: [
    ["左薬指１", "左薬指２", "左薬指３"],
    ["右薬指１", "右薬指２", "右薬指３"],
  ],
  pinky: [
    ["左小指１", "左小指２", "左小指３"],
    ["右小指１", "右小指２", "右小指３"],
  ],
} as const;

export const FINGER_SEGMENTS = [
  "thumb",
  "index",
  "middle",
  "ring",
  "pinky",
] as const;

export function normalizeBodyHeight(bboxMinY: number, bboxMaxY: number): number {
  return Math.max(1e-9, bboxMaxY - bboxMinY);
}
