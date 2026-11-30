// A fixed-window rate limiter, in memory.
//
// It exists for two endpoints: login (guess a password) and check-in (guess a
// ticket code). Both are the kind of thing somebody can try thousands of times a
// minute, and both have a small enough answer space that a limit genuinely helps.
//
// A fixed window is not the most precise algorithm, but it is small enough to
// read and correct: it can allow up to 2x the limit across a window boundary, and
// that is fine for stopping a flood.
//
// One honest limitation: this lives in ONE process. Two servers behind a load
// balancer each get their own counters, so the real limit becomes N times the
// configured one. Moving it to a shared store is the fix when that matters; a
// comment claiming otherwise would be worse than this note.

export function createRateLimiter({ limit, windowMs, now = () => Date.now() }) {
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError('limit must be a positive integer');
  if (!Number.isInteger(windowMs) || windowMs < 1) throw new TypeError('windowMs must be a positive integer');

  const buckets = new Map(); // key -> { count, resetAt }

  function prune(current) {
    // Without this the map grows once per distinct key and never shrinks, which
    // is its own denial of service.
    if (buckets.size < 1000) return;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= current) buckets.delete(key);
    }
  }

  return {
    // Returns { allowed, remaining, resetAt, retryAfterSeconds }.
    check(key) {
      const current = now();
      let bucket = buckets.get(key);

      if (!bucket || bucket.resetAt <= current) {
        bucket = { count: 0, resetAt: current + windowMs };
        buckets.set(key, bucket);
        prune(current);
      }

      bucket.count += 1;
      const allowed = bucket.count <= limit;

      return {
        allowed,
        remaining: Math.max(0, limit - bucket.count),
        resetAt: bucket.resetAt,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - current) / 1000)),
      };
    },

    // For tests, and for an explicit unlock after a successful login: someone who
    // proves they know their password should not stay blocked by their earlier
    // fumbles.
    reset(key) {
      buckets.delete(key);
    },

    get size() {
      return buckets.size;
    },
  };
}

// The address to count against. Behind a proxy this would need X-Forwarded-For,
// and trusting that header without a proxy is a way to evade the limit entirely,
// so it is not read here.
export function clientKey(req) {
  const address = req.socket?.remoteAddress ?? 'unknown';
  // An IPv4-mapped IPv6 address is the same client as its IPv4 form.
  return address.startsWith('::ffff:') ? address.slice(7) : address;
}
