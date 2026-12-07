interface RateLimitRecord {
  timestamps: number[];
  expiresAt: number;
}

const MAX_TRACKED_KEYS = 10_000;
const tracker = new Map<string, RateLimitRecord>();

function pruneExpired(now: number) {
  for (const [k, rec] of tracker.entries()) {
    if (rec.expiresAt <= now) {
      tracker.delete(k);
    }
  }
}

/**
 * Bounded sliding-window rate limiter with automatic expiry eviction.
 * Note: For multi-instance serverless deployments requiring globally shared limits,
 * back this interface with Redis (e.g. Upstash).
 */
export function isAllowed(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();

  if (tracker.size >= MAX_TRACKED_KEYS) {
    pruneExpired(now);
    if (tracker.size >= MAX_TRACKED_KEYS) {
      const oldestKey = tracker.keys().next().value;
      if (oldestKey) tracker.delete(oldestKey);
    }
  }

  const record = tracker.get(key);

  if (!record) {
    tracker.set(key, { timestamps: [now], expiresAt: now + windowMs });
    return true;
  }

  const activeTimestamps = record.timestamps.filter((t) => now - t < windowMs);

  if (activeTimestamps.length >= limit) {
    record.timestamps = activeTimestamps;
    record.expiresAt = now + windowMs;
    return false;
  }

  activeTimestamps.push(now);
  tracker.set(key, { timestamps: activeTimestamps, expiresAt: now + windowMs });
  return true;
}
