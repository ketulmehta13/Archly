/**
 * Sliding-window rate limiter keyed by caller (user id or IP). In-memory, so
 * the limit is per server instance: fine for a single Node process and as a
 * first line of defence on serverless. Swap `store` for a shared store
 * (Mongo/Redis) to enforce it globally.
 */

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  /** Milliseconds until the next request would be allowed (0 when ok). */
  retryAfterMs: number;
}

export interface RateLimiter {
  check(key: string, now?: number): RateLimitResult;
  reset(): void;
}

export function createRateLimiter(opts: { limit: number; windowMs: number; maxKeys?: number }): RateLimiter {
  const store = new Map<string, number[]>();
  const maxKeys = opts.maxKeys ?? 10_000;

  return {
    check(key, now = Date.now()) {
      const since = now - opts.windowMs;
      const hits = (store.get(key) ?? []).filter((t) => t > since);

      if (hits.length >= opts.limit) {
        store.set(key, hits);
        return { ok: false, remaining: 0, retryAfterMs: hits[0]! + opts.windowMs - now };
      }

      hits.push(now);
      // Map preserves insertion order: re-insert so the oldest key is evicted first.
      store.delete(key);
      store.set(key, hits);
      if (store.size > maxKeys) store.delete(store.keys().next().value!);
      return { ok: true, remaining: opts.limit - hits.length, retryAfterMs: 0 };
    },
    reset() {
      store.clear();
    },
  };
}
