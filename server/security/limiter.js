/** Sliding-window request limiter. In-memory: fine for one process, swap for Redis when scaling out. */
export function createLimiter({ windowMs, max }) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, stamps] of hits) {
      if (stamps.at(-1) <= cutoff) hits.delete(key);
    }
  }, Math.max(windowMs, 30_000));
  sweep.unref();

  return {
    hit(key) {
      const now = Date.now();
      const stamps = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
      if (stamps.length >= max) {
        hits.set(key, stamps);
        return { allowed: false, retryAfterMs: stamps[0] + windowMs - now };
      }
      stamps.push(now);
      hits.set(key, stamps);
      return { allowed: true, retryAfterMs: 0 };
    },
    reset(key) {
      hits.delete(key);
    },
  };
}

/** Failure counter that locks a key out for a while. Treats unknown and known accounts identically. */
export function createLockout({ maxFailures, lockMs }) {
  const state = new Map();
  return {
    retryAfterMs(key) {
      const entry = state.get(key);
      if (!entry?.lockedUntil) return 0;
      const left = entry.lockedUntil - Date.now();
      if (left <= 0) {
        state.delete(key);
        return 0;
      }
      return left;
    },
    fail(key) {
      const entry = state.get(key) ?? { failures: 0, lockedUntil: 0 };
      entry.failures += 1;
      if (entry.failures >= maxFailures) entry.lockedUntil = Date.now() + lockMs;
      state.set(key, entry);
    },
    clear(key) {
      state.delete(key);
    },
  };
}
