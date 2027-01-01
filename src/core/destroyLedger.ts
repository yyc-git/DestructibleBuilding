/** 破坏账本：全图覆盖、确定可算、不可见也保留（D24/D32；engine-free）。 */
import { entityAt, type WorldEntity } from "./entities.ts";
import { getWorldData, iterateRect } from "./worldData.ts";
import { initialHpOf, isBigBuildingEntity, applyHitV2, type V2DamageState, type V2Stage, type V2Hit } from "./v2Destruction.ts";

export type LedgerEntityKind = "building";
export type DamageEventKind = "footstep" | "blast" | "direct";

export interface EntityDamage {
  kind: LedgerEntityKind;
  hp: number;
  maxHp: number;
  deadParts?: string[];
  pendingFloors?: number[];
  partDamage?: Record<string, number>;
  failed?: number;
  lost?: number;
  collapsed: boolean;
  stage?: V2Stage;
  atSeq?: number;
}

export interface DamageEvent {
  seq: number;
  kind: DamageEventKind;
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  forceSize: number;
  damageType: string;
  weaponProfile: Record<string, unknown>;
}

export interface LedgerChangedRect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface DestroyLedger {
  entries: Map<string, EntityDamage>;
  events: DamageEvent[];
  settledSeq: number;
  revision: number;
  changedKeys: Set<string>;
  changedAll: boolean;
  changedEventRects: LedgerChangedRect[];
}

export interface LedgerChanges {
  keys: string[];
  all: boolean;
  eventRects: LedgerChangedRect[];
}

export function takeChangedKeys(ledger: DestroyLedger): LedgerChanges {
  const keys = [...ledger.changedKeys];
  ledger.changedKeys.clear();
  const all = ledger.changedAll === true;
  ledger.changedAll = false;
  const eventRects = ledger.changedEventRects.slice();
  ledger.changedEventRects.length = 0;
  if (all) {
    keys.length = 0;
    eventRects.length = 0;
  }
  return { keys, all, eventRects };
}

function markEntryChanged(ledger: DestroyLedger, key: string): void {
  ledger.changedKeys.add(key);
}

function markEventChanged(ledger: DestroyLedger, event: DamageEvent): void {
  ledger.changedEventRects.push({ minX: event.minX, minZ: event.minZ, maxX: event.maxX, maxZ: event.maxZ });
}

export interface DamageEventInput {
  kind: DamageEventKind;
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  forceSize: number;
  damageType: string;
  weaponProfile?: Record<string, unknown>;
}

export interface K7ProgressPatch {
  deadParts?: string[];
  pendingFloors?: number[];
  partDamage?: Record<string, number>;
  failed?: number;
  lost?: number;
  hp?: number;
  collapsed?: boolean;
  stage?: V2Stage;
}

export interface ResolvedEntityState {
  key: string;
  kind: LedgerEntityKind;
  hp: number;
  maxHp: number;
  deadParts: string[];
  pendingFloors: number[];
  partDamage: Record<string, number>;
  failed: number;
  lost: number;
  collapsed: boolean;
  stage?: V2Stage;
}

export function createLedger(): DestroyLedger {
  return {
    entries: new Map<string, EntityDamage>(),
    events: [],
    settledSeq: 0,
    revision: 0,
    changedKeys: new Set<string>(),
    changedAll: false,
    changedEventRects: [],
  };
}

export function clearAll(ledger: DestroyLedger): void {
  ledger.entries.clear();
  ledger.events.length = 0;
  ledger.settledSeq = 0;
  ledger.changedKeys.clear();
  ledger.changedEventRects.length = 0;
  ledger.changedAll = true;
  ledger.revision += 1;
}

function entityKindOf(entity: WorldEntity): LedgerEntityKind {
  return entity.type;
}

const BIG_ELIGIBLE: Record<LedgerEntityKind, boolean> = {
  building: true,
};

function initialStateOf(entity: WorldEntity): EntityDamage {
  const kind = entityKindOf(entity);
  const big = BIG_ELIGIBLE[kind] && isBigBuildingEntity(entity);
  const maxHp = initialHpOf(kind, big);
  return { kind, hp: maxHp, maxHp, collapsed: false };
}

function pointInRect(x: number, z: number, minX: number, minZ: number, maxX: number, maxZ: number): boolean {
  return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
}

function profileNumber(profile: Record<string, unknown>, key: string): number | undefined {
  const v = profile[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function hitFromEvent(event: DamageEvent): V2Hit {
  const p = event.weaponProfile ?? {};
  return {
    forceSize: event.forceSize,
    originForce: profileNumber(p, "originForce") ?? event.forceSize,
    defenseFactor: profileNumber(p, "defenseFactor"),
    armorRatio: profileNumber(p, "armorRatio"),
    armorStrength: profileNumber(p, "armorStrength"),
    armorPiercingForceRatio: profileNumber(p, "armorPiercingForceRatio"),
  };
}

function applyEventToState(state: EntityDamage, event: DamageEvent): EntityDamage {
  const v2State: V2DamageState = {
    kind: state.kind,
    hp: state.hp,
    maxHp: state.maxHp,
    collapsed: state.collapsed,
    stage: state.stage,
  };
  const res = applyHitV2(v2State, hitFromEvent(event));
  const collapsed = state.collapsed || res.collapsed || res.hp <= 0;
  return {
    ...state,
    hp: res.hp,
    collapsed,
    stage: collapsed ? "destroyed" : res.stage,
  };
}

function lastSeqOf(ledger: DestroyLedger): number {
  const events = ledger.events;
  const lastEventSeq = events.length > 0 ? events[events.length - 1].seq : 0;
  return Math.max(ledger.settledSeq, lastEventSeq);
}

export const MAX_LEDGER_EVENTS = 256;

/** 事件日志有界化：达到上限时把全部事件物化进 entries（atSeq=当前 seq）并清空 events；下一次事件 seq 继续递增。 */
export function compactLedgerEvents(
  ledger: DestroyLedger,
  seed: number,
  maxEvents: number = MAX_LEDGER_EVENTS,
): number {
  if (ledger.events.length < maxEvents) return 0;
  const lastSeq = lastSeqOf(ledger);
  const keys = new Set<string>();
  const data = getWorldData(seed);
  for (const event of ledger.events) {
    const rect = { minX: event.minX, minZ: event.minZ, maxX: event.maxX, maxZ: event.maxZ };
    iterateRect(data, rect, undefined, (entity) => {
      keys.add(entity.key);
    });
  }
  for (const key of keys) {
    const resolved = resolveEntityState(ledger, seed, key);
    if (!resolved) continue;
    ledger.entries.set(key, {
      kind: resolved.kind,
      hp: resolved.hp,
      maxHp: resolved.maxHp,
      deadParts: resolved.deadParts.length > 0 ? [...resolved.deadParts] : undefined,
      pendingFloors: resolved.pendingFloors.length > 0 ? [...resolved.pendingFloors] : undefined,
      partDamage: Object.keys(resolved.partDamage).length > 0 ? { ...resolved.partDamage } : undefined,
      failed: resolved.failed,
      lost: resolved.lost,
      collapsed: resolved.collapsed,
      stage: resolved.stage,
      atSeq: lastSeq,
    });
    markEntryChanged(ledger, key);
  }
  ledger.events.length = 0;
  ledger.settledSeq = lastSeq;
  ledger.revision += 1;
  return keys.size;
}

/** 区域事件（惰性 canonical：只写 seq 事件日志；resolve 时按世界几何重放，不依赖可见性）。 */
export function applyDamageEvent(ledger: DestroyLedger, input: DamageEventInput): DamageEvent {
  const event: DamageEvent = {
    seq: lastSeqOf(ledger) + 1,
    kind: input.kind,
    minX: input.minX,
    minZ: input.minZ,
    maxX: input.maxX,
    maxZ: input.maxZ,
    forceSize: input.forceSize,
    damageType: input.damageType,
    weaponProfile: { ...(input.weaponProfile ?? {}) },
  };
  ledger.events.push(event);
  markEventChanged(ledger, event);
  ledger.revision += 1;
  return event;
}

/** 急切实物化（对拍用）：事件日志 + 范围内每个实体立即写入已解析快照（带 atSeq）。 */
export function applyDamageEventEager(
  ledger: DestroyLedger,
  seed: number,
  input: DamageEventInput,
): DamageEvent {
  const event = applyDamageEvent(ledger, input);
  const rect = { minX: event.minX, minZ: event.minZ, maxX: event.maxX, maxZ: event.maxZ };
  const data = getWorldData(seed);
  iterateRect(data, rect, undefined, (entity) => {
    const resolved = resolveEntityState(ledger, seed, entity.key);
    if (!resolved) return;
    ledger.entries.set(entity.key, {
      kind: resolved.kind,
      hp: resolved.hp,
      maxHp: resolved.maxHp,
      deadParts: resolved.deadParts.length > 0 ? [...resolved.deadParts] : undefined,
      pendingFloors: resolved.pendingFloors.length > 0 ? [...resolved.pendingFloors] : undefined,
      partDamage: Object.keys(resolved.partDamage).length > 0 ? { ...resolved.partDamage } : undefined,
      failed: resolved.failed,
      lost: resolved.lost,
      collapsed: resolved.collapsed,
      stage: resolved.stage,
      atSeq: event.seq,
    });
    markEntryChanged(ledger, entity.key);
  });
  ledger.revision += 1;
  return event;
}

/** 直接命中（稀疏 entries）：先解析当前事件状态，再施加 v2 伤害并落 entry（atSeq=当前最后事件）。 */
export function applyDirectHit(
  ledger: DestroyLedger,
  seed: number,
  key: string,
  hit: V2Hit,
): EntityDamage | null {
  const entity = entityAt(seed, key);
  if (!entity) return null;
  const current = resolveEntityState(ledger, seed, key);
  if (!current) return null;
  const res = applyHitV2(
    {
      kind: current.kind,
      hp: current.hp,
      maxHp: current.maxHp,
      collapsed: current.collapsed,
      stage: current.stage,
    },
    hit,
  );
  const entry: EntityDamage = {
    kind: current.kind,
    hp: res.hp,
    maxHp: res.maxHp,
    deadParts: current.deadParts.length > 0 ? [...current.deadParts] : undefined,
    pendingFloors: current.pendingFloors.length > 0 ? [...current.pendingFloors] : undefined,
    partDamage: Object.keys(current.partDamage).length > 0 ? { ...current.partDamage } : undefined,
    failed: current.failed,
    lost: current.lost,
    collapsed: res.collapsed,
    stage: res.stage,
    atSeq: lastSeqOf(ledger),
  };
  ledger.entries.set(key, entry);
  markEntryChanged(ledger, key);
  ledger.revision += 1;
  return entry;
}

/** L1~L3 K7 构件死亡进度写入 entries（deadParts/failed/lost/hp/collapsed/stage）。 */
export function applyK7Progress(
  ledger: DestroyLedger,
  seed: number,
  key: string,
  patch: K7ProgressPatch,
): EntityDamage | null {
  const entity = entityAt(seed, key);
  if (!entity) return null;
  // branch-justification: K7 构件进度只属于建筑（树/prop 是整栋 200 HP 语义，无 deadParts）；实体类型是封闭枚举，无法配置化
  if (entity.type !== "building") return null;
  const current = resolveEntityState(ledger, seed, key);
  if (!current) return null;
  const prevEntry = ledger.entries.get(key);
  const k7Done = patch.failed === 0 && patch.collapsed !== false && (patch.hp === undefined || patch.hp <= 0);
  const collapsed = (patch.collapsed ?? current.collapsed) || k7Done || (patch.hp !== undefined && patch.hp <= 0);
  const entry: EntityDamage = {
    kind: current.kind,
    hp: patch.hp ?? (k7Done ? 0 : current.hp),
    maxHp: current.maxHp,
    deadParts: patch.deadParts
      ? [...patch.deadParts]
      : current.deadParts.length > 0
        ? [...current.deadParts]
        : undefined,
    pendingFloors: patch.pendingFloors
      ? [...patch.pendingFloors]
      : current.pendingFloors.length > 0
        ? [...current.pendingFloors]
        : undefined,
    partDamage: patch.partDamage
      ? { ...patch.partDamage }
      : Object.keys(current.partDamage).length > 0
        ? { ...current.partDamage }
        : undefined,
    failed: patch.failed !== undefined ? patch.failed : prevEntry?.failed,
    lost: patch.lost !== undefined ? patch.lost : prevEntry?.lost,
    collapsed,
    stage: patch.stage ?? (collapsed ? "destroyed" : current.stage),
    atSeq: lastSeqOf(ledger),
  };
  ledger.entries.set(key, entry);
  markEntryChanged(ledger, key);
  ledger.revision += 1;
  return entry;
}

/** 纯确定解析：entityAt(key) → 初始 HP → 重放覆盖该实体的 events → 叠加 entries（直接命中/K7 状态）。 */
export function resolveEntityState(
  ledger: DestroyLedger,
  seed: number,
  key: string,
): ResolvedEntityState | null {
  const entity = entityAt(seed, key);
  if (!entity) return null;
  const entry = ledger.entries.get(key);
  let state: EntityDamage = entry
    ? {
        kind: entry.kind,
        hp: entry.hp,
        maxHp: entry.maxHp,
        deadParts: entry.deadParts ? [...entry.deadParts] : undefined,
        pendingFloors: entry.pendingFloors ? [...entry.pendingFloors] : undefined,
        partDamage: entry.partDamage ? { ...entry.partDamage } : undefined,
        failed: entry.failed,
        lost: entry.lost,
        collapsed: entry.collapsed,
        stage: entry.stage,
      }
    : initialStateOf(entity);
  const fromSeq = entry?.atSeq ?? 0;
  for (const event of ledger.events) {
    if (event.seq <= fromSeq) continue;
    if (!pointInRect(entity.x, entity.z, event.minX, event.minZ, event.maxX, event.maxZ)) continue;
    state = applyEventToState(state, event);
  }
  const stage = state.stage ?? (state.collapsed ? "destroyed" : state.hp < state.maxHp ? "stressing" : undefined);
  return {
    key,
    kind: state.kind,
    hp: state.hp,
    maxHp: state.maxHp,
    deadParts: state.deadParts ? [...state.deadParts] : [],
    pendingFloors: state.pendingFloors ? [...state.pendingFloors] : [],
    partDamage: state.partDamage ? { ...state.partDamage } : {},
    failed: state.failed ?? 0,
    lost: state.lost ?? 0,
    collapsed: state.collapsed,
    stage,
  };
}
