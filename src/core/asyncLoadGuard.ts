// 异步加载 stale-token 守卫（纯函数，可单测）：await 之后重新判 stale，
// 过期则 dispose 加载结果且不应用（防并发切换级别 / disposed 后旧层覆盖当前层）。
export interface AsyncLoadGuardOptions<T> {
  load: () => Promise<T>;
  isStale: () => boolean;
  dispose: (value: T) => void;
}

export interface AsyncLoadGuardResult<T> {
  stale: boolean;
  value: T | null;
}

export async function runGuardedAsyncLoad<T>(
  opts: AsyncLoadGuardOptions<T>,
): Promise<AsyncLoadGuardResult<T>> {
  const value = await opts.load();
  if (opts.isStale()) {
    opts.dispose(value);
    return { stale: true, value: null };
  }
  return { stale: false, value };
}
