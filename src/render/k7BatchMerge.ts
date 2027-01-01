/** 纯函数：把 vendor K7 按 type+64m 桶拆出的 batch 合并/增量归并到每 type 一个 batch。
 *  只改 item.b / item.i（batch 下标）指向，不碰 vendor 代码；packed 槽位统一存它处。 */

export interface K7BatchMergeResult {
  before: number;
  after: number;
  touched: string[];
}

export function mergeK7Batches(city: { batches?: Record<string, any> }): K7BatchMergeResult {
  const batches: Record<string, any> = city.batches ?? {};
  const entries = Object.entries(batches);
  const before = entries.length;
  const targets = new Map<string, any>();
  for (const [key, batch] of entries) {
    if (!batch) continue;
    const type: string = batch.type;
    if (targets.has(type)) continue;
    const isMergedTarget = key === type && !batch.local;
    targets.set(type, isMergedTarget ? batch : { type, local: false, items: [] });
  }
  const touchedSet = new Set<string>();
  for (const [, batch] of entries) {
    if (!batch) continue;
    const type: string = batch.type;
    const target = targets.get(type);
    if (!target || batch === target) continue;
    for (const item of batch.items ?? []) {
      item.b = target;
      item.i = target.items.length;
      target.items.push(item);
    }
    touchedSet.add(type);
  }
  const next: Record<string, any> = {};
  for (const [type, target] of targets) {
    target.__key = type;
    next[type] = target;
  }
  city.batches = next;
  return { before, after: targets.size, touched: [...touchedSet] };
}
